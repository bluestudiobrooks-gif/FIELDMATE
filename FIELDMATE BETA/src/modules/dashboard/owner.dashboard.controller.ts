// ============================================================
// FIELDMATE BETA 1 — Owner Dashboard API
// Real-time aggregated data for tenant dashboards
// All queries filtered by tenantId (RLS-enforced)
// ============================================================

import { Router, Request, Response } from 'express';
import { PrismaClient, CheckEventType } from '@prisma/client';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { asyncHandler, AppError } from '../../middleware/error-handler';
import { generateSiteMapUrl } from '../maps/maps.service';
import { calculateStorageUsed } from '../storage/nas.storage.service';

const router = Router();
const prisma = new PrismaClient();

// ============================================================
// GET /api/v1/dashboard/owner
// Owner/Admin dashboard — initial data load
// ============================================================

router.get(
  '/owner',
  authMiddleware,
  rbacMiddleware(['OWNER', 'ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as any).user;
    const ownerId = user.ownerId;

    if (!ownerId) throw AppError.forbidden('No tenant context');

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay()); // Sunday

    // Run all queries in parallel for speed
    const [
      activeEmployeesToday,
      weeklyHours,
      projects,
      liveTvVideos,
      pendingPayrolls,
      recentCheckIns,
      employeeCounts,
    ] = await Promise.all([
      // 1. Employees who checked in today
      prisma.checkEvent.findMany({
        where: {
          user: { ownerId },
          eventType: 'CHECK_IN',
          validation: 'GPS_VALID',
          timestamp: { gte: todayStart },
        },
        select: {
          userId: true,
          projectId: true,
          timestamp: true,
          distanceMeters: true,
          user: {
            select: {
              employeeId: true,
              firstName: true,
              lastName: true,
            },
          },
          project: {
            select: { name: true, code: true },
          },
        },
        distinct: ['userId'],
        orderBy: { timestamp: 'desc' },
      }),

      // 2. Total hours worked this week (aggregate check-in/out pairs)
      prisma.checkEvent.findMany({
        where: {
          user: { ownerId },
          validation: 'GPS_VALID',
          timestamp: { gte: weekStart },
        },
        select: {
          userId: true,
          eventType: true,
          timestamp: true,
        },
        orderBy: { timestamp: 'asc' },
      }),

      // 3. Projects with budget progress
      prisma.project.findMany({
        where: { ownerId, isActive: true },
        select: {
          id: true,
          name: true,
          code: true,
          geoLat: true,
          geoLng: true,
          geoRadiusMeters: true,
          budgetTotal: true,
          budgetSpent: true,
          startDate: true,
          endDate: true,
          _count: {
            select: { assignments: true, checkEvents: true },
          },
        },
        orderBy: { name: 'asc' },
      }),

      // 4. Live Site TV status
      prisma.liveSiteVideo.findMany({
        where: { ownerId, isActive: true },
        select: {
          id: true,
          projectId: true,
          title: true,
          fileSizeBytes: true,
          createdAt: true,
          project: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),

      // 5. Pending payroll runs
      prisma.payrollRun.findMany({
        where: {
          ownerId,
          status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
        },
        select: {
          id: true,
          status: true,
          periodStart: true,
          periodEnd: true,
          totalGross: true,
          totalNet: true,
          disputeDeadline: true,
          _count: { select: { entries: true, disputes: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),

      // 6. Last 10 check-in events
      prisma.checkEvent.findMany({
        where: { user: { ownerId }, validation: 'GPS_VALID' },
        select: {
          id: true,
          eventType: true,
          timestamp: true,
          distanceMeters: true,
          user: {
            select: { employeeId: true, firstName: true, lastName: true },
          },
          project: { select: { name: true } },
        },
        orderBy: { timestamp: 'desc' },
        take: 10,
      }),

      // 7. Employee counts by role
      prisma.user.groupBy({
        by: ['role'],
        where: { ownerId, isActive: true },
        _count: true,
      }),
    ]);

    // Calculate weekly hours from check event pairs
    const weeklyHoursByEmployee = computeWeeklyHours(weeklyHours);

    // Generate static map URLs for projects
    const projectsWithMaps = projects.map((p) => ({
      ...p,
      budgetProgress: p.budgetTotal
        ? parseFloat(
            ((Number(p.budgetSpent) / Number(p.budgetTotal)) * 100).toFixed(1)
          )
        : null,
      staticMapUrl: generateSiteMapUrl(
        Number(p.geoLat),
        Number(p.geoLng),
        p.geoRadiusMeters
      ),
    }));

    // Storage usage
    const storageUsedBytes = calculateStorageUsed(ownerId);
    const owner = await prisma.owner.findUniqueOrThrow({
      where: { id: ownerId },
      select: { storageQuotaGb: true, companyName: true },
    });

    return res.json({
      success: true,
      data: {
        company: owner.companyName,
        overview: {
          activeEmployeesToday: activeEmployeesToday.length,
          totalEmployees: employeeCounts.reduce((s, c) => s + c._count, 0),
          employeesByRole: Object.fromEntries(
            employeeCounts.map((c) => [c.role, c._count])
          ),
          weeklyHoursTotal: Object.values(weeklyHoursByEmployee).reduce(
            (s, h) => s + h,
            0
          ),
        },
        activeToday: activeEmployeesToday,
        weeklyHoursByEmployee,
        projects: projectsWithMaps,
        liveSiteTv: liveTvVideos,
        pendingPayrolls,
        recentActivity: recentCheckIns,
        storage: {
          usedBytes: storageUsedBytes,
          usedGb: parseFloat((storageUsedBytes / 1e9).toFixed(2)),
          quotaGb: owner.storageQuotaGb,
          percentUsed: parseFloat(
            ((storageUsedBytes / (owner.storageQuotaGb * 1e9)) * 100).toFixed(1)
          ),
        },
      },
    });
  })
);

// ============================================================
// HELPER: Compute hours from check event pairs
// ============================================================

function computeWeeklyHours(
  events: Array<{ userId: string; eventType: string; timestamp: Date }>
): Record<string, number> {
  const hoursByUser: Record<string, number> = {};
  const lastCheckIn: Record<string, Date> = {};

  for (const event of events) {
    if (event.eventType === CheckEventType.CHECK_IN) {
      lastCheckIn[event.userId] = event.timestamp;
    } else if (
      event.eventType === CheckEventType.CHECK_OUT &&
      lastCheckIn[event.userId]
    ) {
      const diffMs =
        event.timestamp.getTime() - lastCheckIn[event.userId].getTime();
      const hours = diffMs / (1000 * 60 * 60);
      hoursByUser[event.userId] =
        (hoursByUser[event.userId] || 0) + parseFloat(hours.toFixed(2));
      delete lastCheckIn[event.userId];
    }
  }

  return hoursByUser;
}

export default router;
