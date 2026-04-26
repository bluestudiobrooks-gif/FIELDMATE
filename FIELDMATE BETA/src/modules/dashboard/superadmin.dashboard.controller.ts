// ============================================================
// FIELDMATE BETA 1 — Super Admin Dashboard API
// Platform-wide monitoring and metrics
// ============================================================

import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { asyncHandler } from '../../middleware/error-handler';
import { getConnectionStats } from '../websocket/websocket.server';

const router = Router();
const prisma = new PrismaClient();
const NAS_MOUNT_PATH = process.env.NAS_MOUNT_PATH || '/mnt/fieldmate-nas';

// ============================================================
// GET /api/v1/dashboard/superadmin
// Platform metrics for Super Admin monitoring
// ============================================================

router.get(
  '/superadmin',
  authMiddleware,
  rbacMiddleware(['SUPER_ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const last30Days = new Date(now);
    last30Days.setDate(last30Days.getDate() - 30);

    const [
      ownerStats,
      globalCheckInsToday,
      globalCheckIns30d,
      activeSubscriptions,
      payrollMetrics,
      userCounts,
      recentSupportLogs,
      platformConfig,
    ] = await Promise.all([
      // 1. Owner counts by subscription status
      prisma.owner.groupBy({
        by: ['subscriptionStatus'],
        _count: true,
      }),

      // 2. Global check-ins today
      prisma.checkEvent.count({
        where: { timestamp: { gte: todayStart } },
      }),

      // 3. Global check-ins last 30 days
      prisma.checkEvent.count({
        where: { timestamp: { gte: last30Days } },
      }),

      // 4. Active subscription details
      prisma.owner.findMany({
        where: { isActive: true },
        select: {
          id: true,
          companyName: true,
          email: true,
          subscriptionStatus: true,
          province: true,
          storageUsedBytes: true,
          storageQuotaGb: true,
          createdAt: true,
          _count: {
            select: { users: true, projects: true },
          },
        },
        orderBy: { companyName: 'asc' },
      }),

      // 5. Payroll metrics
      prisma.payrollRun.aggregate({
        _count: true,
        _sum: { totalGross: true, totalNet: true },
        where: {
          status: 'PROCESSED',
          processedAt: { gte: last30Days },
        },
      }),

      // 6. Total users by role across platform
      prisma.user.groupBy({
        by: ['role'],
        _count: true,
        where: { isActive: true },
      }),

      // 7. Recent support logs
      prisma.supportLog.findMany({
        select: {
          id: true,
          action: true,
          notes: true,
          createdAt: true,
          owner: { select: { companyName: true } },
          admin: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),

      // 8. Platform config
      prisma.platformConfig.findFirst(),
    ]);

    // NAS storage metrics
    const nasMetrics = getNasStorageMetrics();

    // WebSocket connection stats
    const wsStats = getConnectionStats();

    // Subscription summary
    const subscriptionSummary: Record<string, number> = {};
    for (const s of ownerStats) {
      subscriptionSummary[s.subscriptionStatus] = s._count;
    }

    // User role summary
    const roleSummary: Record<string, number> = {};
    for (const u of userCounts) {
      roleSummary[u.role] = u._count;
    }

    // Owners with storage warning (>80% used)
    const storageAlerts = activeSubscriptions
      .filter((o) => {
        const used = Number(o.storageUsedBytes);
        const quota = o.storageQuotaGb * 1e9;
        return quota > 0 && used / quota > 0.8;
      })
      .map((o) => ({
        companyName: o.companyName,
        usedGb: parseFloat((Number(o.storageUsedBytes) / 1e9).toFixed(2)),
        quotaGb: o.storageQuotaGb,
        percentUsed: parseFloat(
          ((Number(o.storageUsedBytes) / (o.storageQuotaGb * 1e9)) * 100).toFixed(1)
        ),
      }));

    return res.json({
      success: true,
      data: {
        platform: {
          totalOwners: Object.values(subscriptionSummary).reduce((s, c) => s + c, 0),
          subscriptionBreakdown: subscriptionSummary,
          totalUsers: Object.values(roleSummary).reduce((s, c) => s + c, 0),
          usersByRole: roleSummary,
          showPricing: platformConfig?.showPricing ?? true,
          maintenanceMode: platformConfig?.maintenanceMode ?? false,
        },
        activity: {
          checkInsToday: globalCheckInsToday,
          checkInsLast30Days: globalCheckIns30d,
          avgCheckInsPerDay: Math.round(globalCheckIns30d / 30),
        },
        payroll: {
          processedLast30Days: payrollMetrics._count,
          totalGrossProcessed: Number(payrollMetrics._sum.totalGross) || 0,
          totalNetProcessed: Number(payrollMetrics._sum.totalNet) || 0,
        },
        storage: {
          nas: nasMetrics,
          alerts: storageAlerts,
        },
        websockets: {
          totalConnections: wsStats.totalConnections,
          rooms: Object.fromEntries(wsStats.rooms),
        },
        owners: activeSubscriptions.map((o) => ({
          id: o.id,
          companyName: o.companyName,
          email: o.email,
          status: o.subscriptionStatus,
          province: o.province,
          users: o._count.users,
          projects: o._count.projects,
          storageUsedGb: parseFloat((Number(o.storageUsedBytes) / 1e9).toFixed(2)),
          storageQuotaGb: o.storageQuotaGb,
          createdAt: o.createdAt,
        })),
        recentSupport: recentSupportLogs,
      },
    });
  })
);

// ============================================================
// HELPER: NAS storage system metrics
// ============================================================

function getNasStorageMetrics(): {
  mountPath: string;
  isAccessible: boolean;
  totalTenantDirs: number;
} {
  const isAccessible = fs.existsSync(NAS_MOUNT_PATH);
  let totalTenantDirs = 0;

  if (isAccessible) {
    try {
      const entries = fs.readdirSync(NAS_MOUNT_PATH, { withFileTypes: true });
      totalTenantDirs = entries.filter((e) => e.isDirectory()).length;
    } catch {
      // NAS might be temporarily unreachable
    }
  }

  return {
    mountPath: NAS_MOUNT_PATH,
    isAccessible,
    totalTenantDirs,
  };
}

export default router;
