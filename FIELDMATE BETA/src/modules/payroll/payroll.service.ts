// ============================================================
// FIELDMATE BETA 1 — Payroll Service
// Orchestrates payroll generation, approval, and disputes
// ============================================================

import { PrismaClient, PayrollStatus, CheckEventType } from '@prisma/client';
import { calculatePayroll, PayrollInput } from '../../engine/canadian-payroll';

const prisma = new PrismaClient();

// ============================================================
// STEP 1: Generate Payroll Run (Admin only)
// Collects all check events for the period, calculates pay
// ============================================================

interface GeneratePayrollInput {
  ownerId: string;
  generatedBy: string; // Admin user ID
  periodStart: Date;
  periodEnd: Date;
  payFrequency?: string;
}

export async function generatePayrollRun(input: GeneratePayrollInput) {
  // 1. Get all active employees for this owner
  const employees = await prisma.user.findMany({
    where: {
      ownerId: input.ownerId,
      role: 'EMPLOYEE',
      isActive: true,
    },
  });

  // 2. Create the payroll run
  const payrollRun = await prisma.payrollRun.create({
    data: {
      ownerId: input.ownerId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      generatedBy: input.generatedBy,
      status: 'DRAFT',
    },
  });

  // 3. Calculate payroll for each employee
  const entries = [];

  for (const emp of employees) {
    // Get all check events for this employee in the period
    const checkEvents = await prisma.checkEvent.findMany({
      where: {
        userId: emp.id,
        timestamp: {
          gte: input.periodStart,
          lte: input.periodEnd,
        },
        validation: 'GPS_VALID',
      },
      orderBy: { timestamp: 'asc' },
    });

    // Pair check-ins with check-outs to compute hours
    const { regularHours, overtimeHours } = computeHoursFromEvents(
      checkEvents,
      emp.province
    );

    // Get YTD totals for cap calculations
    const ytd = await getYTDTotals(emp.id, input.periodStart);

    // Run payroll engine
    const payrollInput: PayrollInput = {
      employeeId: emp.employeeId,
      hourlyRate: Number(emp.hourlyRate) || 0,
      overtimeMultiplier: Number(emp.overtimeMultiplier),
      province: emp.province,
      payFrequency: input.payFrequency || 'biweekly',
      regularHours,
      overtimeHours,
      ytdGrossEarnings: ytd.grossEarnings,
      ytdCppContributions: ytd.cppContributions,
      ytdEiPremiums: ytd.eiPremiums,
    };

    const result = calculatePayroll(payrollInput);

    // Create the payroll entry
    const entry = await prisma.payrollEntry.create({
      data: {
        payrollRunId: payrollRun.id,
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
  }

  // 4. Update payroll run totals
  const totals = entries.reduce(
    (acc, e) => ({
      gross: acc.gross + Number(e.grossPay),
      deductions: acc.deductions + Number(e.totalDeductions),
      net: acc.net + Number(e.netPay),
    }),
    { gross: 0, deductions: 0, net: 0 }
  );

  const updatedRun = await prisma.payrollRun.update({
    where: { id: payrollRun.id },
    data: {
      totalGross: totals.gross,
      totalDeductions: totals.deductions,
      totalNet: totals.net,
      status: 'PENDING_APPROVAL',
    },
  });

  return { payrollRun: updatedRun, entries, employeeCount: entries.length };
}

// ============================================================
// STEP 2: Owner Approves Payroll
// Sets 3-day dispute window
// ============================================================

export async function approvePayrollRun(
  payrollRunId: string,
  approvedBy: string
) {
  const run = await prisma.payrollRun.findUniqueOrThrow({
    where: { id: payrollRunId },
  });

  if (run.status !== 'PENDING_APPROVAL') {
    throw new Error(`Cannot approve a payroll run with status: ${run.status}`);
  }

  // 3-day dispute deadline
  const disputeDeadline = new Date();
  disputeDeadline.setDate(disputeDeadline.getDate() + 3);

  return prisma.payrollRun.update({
    where: { id: payrollRunId },
    data: {
      status: 'APPROVED',
      approvedBy,
      approvedAt: new Date(),
      disputeDeadline,
    },
  });
}

// ============================================================
// STEP 3: Employee Disputes Payroll (within 3 days)
// ============================================================

export async function disputePayroll(
  payrollRunId: string,
  userId: string,
  reason: string
) {
  const run = await prisma.payrollRun.findUniqueOrThrow({
    where: { id: payrollRunId },
  });

  if (run.status !== 'APPROVED') {
    throw new Error('Can only dispute approved payroll runs.');
  }

  if (run.disputeDeadline && new Date() > run.disputeDeadline) {
    throw new Error('Dispute window has closed (3 days).');
  }

  const dispute = await prisma.payrollDispute.create({
    data: {
      payrollRunId,
      userId,
      reason,
      status: 'OPEN',
    },
  });

  // Mark the run as disputed
  await prisma.payrollRun.update({
    where: { id: payrollRunId },
    data: { status: 'DISPUTED' },
  });

  return dispute;
}

// ============================================================
// STEP 4: Process Payroll (after dispute window)
// ============================================================

export async function processPayrollRun(payrollRunId: string) {
  const run = await prisma.payrollRun.findUniqueOrThrow({
    where: { id: payrollRunId },
  });

  if (run.status !== 'APPROVED') {
    throw new Error('Can only process approved payroll runs.');
  }

  if (run.disputeDeadline && new Date() < run.disputeDeadline) {
    throw new Error('Dispute window has not closed yet.');
  }

  // Check for open disputes
  const openDisputes = await prisma.payrollDispute.count({
    where: { payrollRunId, status: 'OPEN' },
  });

  if (openDisputes > 0) {
    throw new Error(`Cannot process: ${openDisputes} open dispute(s) remaining.`);
  }

  return prisma.payrollRun.update({
    where: { id: payrollRunId },
    data: {
      status: 'PROCESSED',
      processedAt: new Date(),
    },
  });
}

// ============================================================
// HELPER: Compute hours from check-in/out event pairs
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

  // Apply provincial overtime threshold (weekly)
  // This is simplified — real implementation tracks daily thresholds too
  const { weeklyHours } = require('../../engine/canadian-payroll').OVERTIME_THRESHOLDS[province] ||
    { weeklyHours: 44 };

  const regularHours = Math.min(totalHours, weeklyHours);
  const overtimeHours = Math.max(0, totalHours - weeklyHours);

  return {
    regularHours: parseFloat(regularHours.toFixed(2)),
    overtimeHours: parseFloat(overtimeHours.toFixed(2)),
  };
}

// ============================================================
// HELPER: Get year-to-date totals for an employee
// ============================================================

async function getYTDTotals(
  userId: string,
  beforeDate: Date
): Promise<{
  grossEarnings: number;
  cppContributions: number;
  eiPremiums: number;
}> {
  const yearStart = new Date(beforeDate.getFullYear(), 0, 1);

  const result = await prisma.payrollEntry.aggregate({
    where: {
      userId,
      payrollRun: {
        periodEnd: { gte: yearStart, lt: beforeDate },
        status: { in: ['APPROVED', 'PROCESSED'] },
      },
    },
    _sum: {
      grossPay: true,
      cppContribution: true,
      eiPremium: true,
    },
  });

  return {
    grossEarnings: Number(result._sum.grossPay) || 0,
    cppContributions: Number(result._sum.cppContribution) || 0,
    eiPremiums: Number(result._sum.eiPremium) || 0,
  };
}
