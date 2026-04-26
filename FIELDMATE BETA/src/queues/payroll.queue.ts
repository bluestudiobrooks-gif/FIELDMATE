// ============================================================
// FIELDMATE BETA 1 — Payroll Queue Definition
// BullMQ queue for async payroll generation (lazy init)
// ============================================================

import { Queue, QueueEvents } from 'bullmq';
import { createRedisConnection } from '../config/redis';

// ============================================================
// QUEUE NAME
// ============================================================

export const PAYROLL_QUEUE_NAME = 'payroll-generate';

// ============================================================
// JOB DATA INTERFACES
// ============================================================

export interface PayrollJobData {
  payrollRunId: string;
  ownerId: string;
  generatedBy: string;
  periodStart: string;
  periodEnd: string;
  payFrequency: string;
}

export interface PayrollJobResult {
  payrollRunId: string;
  employeeCount: number;
  totalGross: number;
  totalNet: number;
  status: 'completed' | 'failed';
  error?: string;
}

// ============================================================
// LAZY QUEUE SINGLETON
// Queue is NOT created until first enqueue call
// ============================================================

let _payrollQueue: Queue<PayrollJobData, PayrollJobResult> | null = null;

function getPayrollQueue(): Queue<PayrollJobData, PayrollJobResult> {
  if (!_payrollQueue) {
    _payrollQueue = new Queue<PayrollJobData, PayrollJobResult>(
      PAYROLL_QUEUE_NAME,
      {
        connection: createRedisConnection(),
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 50 },
        },
      }
    );
  }
  return _payrollQueue;
}

// ============================================================
// ENQUEUE HELPER
// ============================================================

export async function enqueuePayrollJob(
  data: PayrollJobData
): Promise<string> {
  const queue = getPayrollQueue();

  const job = await queue.add(
    `payroll-${data.ownerId}-${data.periodStart}`,
    data,
    {
      priority: 1,
      jobId: `payroll:${data.ownerId}:${data.periodStart}:${data.periodEnd}`,
    }
  );

  return job.id!;
}
