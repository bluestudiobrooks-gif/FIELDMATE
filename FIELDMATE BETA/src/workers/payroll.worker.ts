// ============================================================
// FIELDMATE BETA 1 — Payroll Worker
// Processes payroll generation jobs from BullMQ
// ============================================================

import { Worker, Job } from 'bullmq';
import { PrismaClient, CheckEventType } from '@prisma/client';
import { createRedisConnection } from '../config/redis';
import {
  PAYROLL_QUEUE_NAME,
  PayrollJobData,
  PayrollJobResult,
} from '../queues/payroll.queue';
import {
  calculatePayroll,
  PayrollInput,
  OVERTIME_THRESHOLDS,
} from '../engine/canadian-payroll';

const prisma = new PrismaClient();

// ============================================================
// WORKER PROCESSOR
// ============================================================

async function processPayrollJob(
  job: Job<PayrollJobData, PayrollJobResult>
): Promise<PayrollJobResult> {
  const { payrollRunId, ownerId, periodStart, periodEnd, payFrequency } = job.data;

  console.log(`[Payroll Worker] Processing job ${job.id} — Run: ${payrollRunId}`);

  try {
    // 1. Verify the run exists and is in DRAFT
    const run = await prisma.payrollRun.findUniqueOrThrow({
      where: { id: payrollRunId },
    });

    if (run.status !== 'DRAFT') {
      throw new Error(`Payroll run is in ${run.status} state, expected DRAFT`);
    }

    // 2. Get all active employees for this owner
    const employees = await prisma.user.findMany({
      where: {
        ownerId,
        role: 'EMPLOYEE',
        isActive: true,
      },
    });

    await job.updateProgress(10);

    // 3. Process each employee
    const entries = [];
    const totalEmployees = employees.length;

    for (let i = 0; i < totalEmployees; i++) {
      const emp = employees[i];

      // Get check events for the period
      const checkEvents = await prisma.checkEvent.findMany({
        where: {
          userId: emp.id,
          timestamp: {
            gte: new Date(periodStart),
            lte: new Date(periodEnd),
          },
          validation: 'GPS_VALID',
        },
        orderBy: { timestamp: 'asc' },
      });

      // Compute hours from event pairs
      const { regularHours, overtimeHours } = computeHoursFromEvents(
        checkEvents,
        emp.province
      );

      // Get YTD totals
      const ytd = await getYTDTotals(emp.id, new Date(periodStart));

      // Run the payroll engine
      const payrollInput: PayrollInput = {
        employeeId: emp.employeeId,
        hourlyRate: Number(emp.hourlyRate) || 0,
        overtimeMultiplier: Number(emp.overtimeMultiplier),
        province: emp.province,
        payFrequency,
        regularHours,
        overtimeHours,
        ytdGrossEarnings: ytd.grossEarnings,
        ytdCppContributions: ytd.cppContributions,
        ytdEiPremiums: ytd.eiPremiums,
      };

      const result = calculatePayroll(payrollInput);

      // Create the entry
      const entry = await prisma.payrollEntry.create({
        data: {
          payrollRunId,
          userId: emp.id,
          regularHours: result.regularHours,
          overtimeHours: result.overtimeHours,
          totalHours: result.totalHours,
          hourlyRate: result.regularPay / (result.regularHours || 1),
          overtimeRate: result.overtimeHours > 0
            ? result.overtimePay / result.overtimeHours
            : Number(emp.hourlyRate) * Number(emp.overtimeMultiplier),
          grossPay: result.grossPay,
          cppContribution: result.cppContribution + result.cpp2Contribution,
          eiPremium: result.eiPremium,
          federalTax: result.federalTax,
          provincialTax: result.provincialTax,
          otherDeductions: result.customDeductions.reduce((s, d) => s + d.amount, 0),
          totalDeductions: result.totalDeductions,
          netPay: result.netPay,
          deductionDetails: result.deductionBreakdown,
        },
      });

      entries.push(entry);

      // Update progress
      const progress = 10 + Math.floor(((i + 1) / totalEmployees) * 80);
      await job.updateProgress(progress);
    }

    // 4. Calculate totals and update the run
    const totals = entries.reduce(
      (acc, e) => ({
        gross: acc.gross + Number(e.grossPay),
        deductions: acc.deductions + Number(e.totalDeductions),
        net: acc.net + Number(e.netPay),
      }),
      { gross: 0, deductions: 0, net: 0 }
    );

    await prisma.payrollRun.update({
      where: { id: payrollRunId },
      data: {
        totalGross: totals.gross,
        totalDeductions: totals.deductions,
        totalNet: totals.net,
        status: 'PENDING_APPROVAL',
      },
    });

    // 5. Audit log
    await prisma.auditLog.create({
      data: {
        employeeId: 'SYSTEM',
        action: 'PAYROLL_GENERATED',
        entityType: 'PayrollRun',
        entityId: payrollRunId,
        metadata: {
          employeeCount: entries.length,
          totalGross: totals.gross,
          totalNet: totals.net,
          periodStart,
          periodEnd,
        },
      },
    });

    await job.updateProgress(100);

    console.log(
      `[Payroll Worker] ✅ Completed — ${entries.length} employees, Gross: $${totals.gross.toFixed(2)}`
    );

    return {
      payrollRunId,
      employeeCount: entries.length,
      totalGross: totals.gross,
      totalNet: totals.net,
      status: 'completed',
    };
  } catch (error: any) {
    console.error(`[Payroll Worker] ❌ Failed:`, error.message);

    // Mark the run as failed via void status
    await prisma.payrollRun.update({
      where: { id: payrollRunId },
      data: { status: 'VOIDED' },
    }).catch(() => {}); // Don't fail the error handler

    return {
      payrollRunId,
      employeeCount: 0,
      totalGross: 0,
      totalNet: 0,
      status: 'failed',
      error: error.message,
    };
  }
}

// ============================================================
// HELPER: Compute hours from paired check-in/out events
// ============================================================

function computeHoursFromEvents(
  events: any[],
  province: string
): { regularHours: number; overtimeHours: number } {
  let totalMinutes = 0;
  let lastCheckIn: Date | null = null;

  for (const event of events) {
    if (event.eventType === CheckEventType.CHECK_IN) {
      lastCheckIn = event.timestamp;
    } else if (event.eventType === CheckEventType.CHECK_OUT && lastCheckIn) {
      const diff = event.timestamp.getTime() - lastCheckIn.getTime();
      totalMinutes += diff / (1000 * 60);
      lastCheckIn = null;
    }
  }

  const totalHours = parseFloat((totalMinutes / 60).toFixed(2));
  const threshold = OVERTIME_THRESHOLDS[province] || { weeklyHours: 44 };
  const regularHours = Math.min(totalHours, threshold.weeklyHours);
  const overtimeHours = Math.max(0, totalHours - threshold.weeklyHours);

  return {
    regularHours: parseFloat(regularHours.toFixed(2)),
    overtimeHours: parseFloat(overtimeHours.toFixed(2)),
  };
}

// ============================================================
// HELPER: Year-to-date totals
// ============================================================

async function getYTDTotals(
  userId: string,
  beforeDate: Date
): Promise<{ grossEarnings: number; cppContributions: number; eiPremiums: number }> {
  const yearStart = new Date(beforeDate.getFullYear(), 0, 1);

  const result = await prisma.payrollEntry.aggregate({
    where: {
      userId,
      payrollRun: {
        periodEnd: { gte: yearStart, lt: beforeDate },
        status: { in: ['APPROVED', 'PROCESSED'] },
      },
    },
    _sum: { grossPay: true, cppContribution: true, eiPremium: true },
  });

  return {
    grossEarnings: Number(result._sum.grossPay) || 0,
    cppContributions: Number(result._sum.cppContribution) || 0,
    eiPremiums: Number(result._sum.eiPremium) || 0,
  };
}

// ============================================================
// CREATE AND EXPORT WORKER
// ============================================================

export function startPayrollWorker(): Worker<PayrollJobData, PayrollJobResult> {
  const worker = new Worker<PayrollJobData, PayrollJobResult>(
    PAYROLL_QUEUE_NAME,
    processPayrollJob,
    {
      connection: createRedisConnection(),
      concurrency: 2,           // Process 2 payroll runs in parallel max
      limiter: {
        max: 5,
        duration: 60_000,       // Max 5 jobs per minute
      },
    }
  );

  worker.on('ready', () => {
    console.log('⚙️  Payroll Worker ready and listening');
  });

  worker.on('completed', (job) => {
    console.log(`[Payroll Worker] Job ${job.id} done`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[Payroll Worker] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
