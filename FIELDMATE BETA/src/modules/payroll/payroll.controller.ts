// ============================================================
// FIELDMATE BETA 1 — Payroll Controller (Async via BullMQ)
// Admin generates payroll → 202 Accepted → Worker processes
// ============================================================

import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { asyncHandler, AppError } from '../../middleware/error-handler';
import {
  generatePayrollSchema,
  disputePayrollSchema,
  uuidParamSchema,
} from '../../utils/validators';
import { enqueuePayrollJob } from '../../queues/payroll.queue';
import {
  approvePayrollRun,
  disputePayroll,
  processPayrollRun,
} from './payroll.service';

const router = Router();
const prisma = new PrismaClient();

// ============================================================
// POST /api/v1/payroll/generate
// Admin generates payroll → returns 202 Accepted immediately
// ============================================================

router.post(
  '/generate',
  authMiddleware,
  rbacMiddleware(['ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const body = generatePayrollSchema.parse(req.body);
    const user = (req as any).user;

    // Create the payroll run record in DRAFT status
    const payrollRun = await prisma.payrollRun.create({
      data: {
        ownerId: user.ownerId,
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        generatedBy: user.id,
        status: 'DRAFT',
      },
    });

    // Enqueue the heavy computation to BullMQ
    const jobId = await enqueuePayrollJob({
      payrollRunId: payrollRun.id,
      ownerId: user.ownerId,
      generatedBy: user.id,
      periodStart: body.periodStart.toISOString(),
      periodEnd: body.periodEnd.toISOString(),
      payFrequency: body.payFrequency,
    });

    // Return immediately — worker handles the rest
    return res.status(202).json({
      success: true,
      message: 'Payroll generation queued. You will be notified when complete.',
      data: {
        payrollRunId: payrollRun.id,
        jobId,
        status: 'DRAFT',
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        statusUrl: `/api/v1/payroll/${payrollRun.id}/status`,
      },
    });
  })
);

// ============================================================
// GET /api/v1/payroll/:id/status
// Poll for payroll generation status
// ============================================================

router.get(
  '/:id/status',
  authMiddleware,
  rbacMiddleware(['ADMIN', 'OWNER']),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = uuidParamSchema.parse(req.params);

    const run = await prisma.payrollRun.findUnique({
      where: { id },
      include: {
        _count: { select: { entries: true } },
      },
    });

    if (!run) throw AppError.notFound('Payroll run');

    return res.json({
      success: true,
      data: {
        id: run.id,
        status: run.status,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
        employeeCount: run._count.entries,
        totalGross: run.totalGross,
        totalDeductions: run.totalDeductions,
        totalNet: run.totalNet,
        approvedAt: run.approvedAt,
        disputeDeadline: run.disputeDeadline,
        processedAt: run.processedAt,
      },
    });
  })
);

// ============================================================
// GET /api/v1/payroll/:id/entries
// Get detailed payroll entries for a run
// ============================================================

router.get(
  '/:id/entries',
  authMiddleware,
  rbacMiddleware(['ADMIN', 'OWNER']),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = uuidParamSchema.parse(req.params);

    const entries = await prisma.payrollEntry.findMany({
      where: { payrollRunId: id },
      include: {
        user: {
          select: {
            employeeId: true,
            firstName: true,
            lastName: true,
            province: true,
          },
        },
      },
      orderBy: { user: { lastName: 'asc' } },
    });

    return res.json({ success: true, data: entries });
  })
);

// ============================================================
// POST /api/v1/payroll/:id/approve
// Owner approves payroll → 3-day dispute window starts
// ============================================================

router.post(
  '/:id/approve',
  authMiddleware,
  rbacMiddleware(['OWNER']),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = uuidParamSchema.parse(req.params);
    const user = (req as any).user;

    const run = await approvePayrollRun(id, user.id);

    return res.json({
      success: true,
      message: 'Payroll approved. Employees have 3 days to dispute.',
      data: {
        id: run.id,
        status: run.status,
        disputeDeadline: run.disputeDeadline,
      },
    });
  })
);

// ============================================================
// POST /api/v1/payroll/:id/dispute
// Employee disputes within 3-day window
// ============================================================

router.post(
  '/:id/dispute',
  authMiddleware,
  rbacMiddleware(['EMPLOYEE']),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = uuidParamSchema.parse(req.params);
    const body = disputePayrollSchema.parse(req.body);
    const user = (req as any).user;

    const dispute = await disputePayroll(id, user.id, body.reason);

    return res.status(201).json({
      success: true,
      message: 'Dispute submitted successfully.',
      data: dispute,
    });
  })
);

// ============================================================
// POST /api/v1/payroll/:id/process
// Finalize payroll after dispute window
// ============================================================

router.post(
  '/:id/process',
  authMiddleware,
  rbacMiddleware(['OWNER', 'ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = uuidParamSchema.parse(req.params);

    const run = await processPayrollRun(id);

    return res.json({
      success: true,
      message: 'Payroll processed successfully.',
      data: {
        id: run.id,
        status: run.status,
        processedAt: run.processedAt,
      },
    });
  })
);

// ============================================================
// GET /api/v1/payroll
// List payroll runs for this owner
// ============================================================

router.get(
  '/',
  authMiddleware,
  rbacMiddleware(['ADMIN', 'OWNER']),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as any).user;

    const runs = await prisma.payrollRun.findMany({
      where: { ownerId: user.ownerId },
      include: {
        _count: { select: { entries: true, disputes: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return res.json({ success: true, data: runs });
  })
);

export default router;
