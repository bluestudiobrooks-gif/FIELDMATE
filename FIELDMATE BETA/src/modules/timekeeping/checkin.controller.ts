// ============================================================
// FIELDMATE BETA 1 — Check-in/Check-out Controller
// Express route handler for GPS-validated timekeeping
// ============================================================

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { validateAndRecordCheckEvent } from './geofence.service';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';

const router = Router();

// ============================================================
// VALIDATION SCHEMA
// ============================================================

const checkEventSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  deviceLat: z
    .number()
    .min(-90)
    .max(90, 'Latitude must be between -90 and 90'),
  deviceLng: z
    .number()
    .min(-180)
    .max(180, 'Longitude must be between -180 and 180'),
  eventType: z.enum(['CHECK_IN', 'CHECK_OUT']),
});

// ============================================================
// POST /api/v1/timekeeping/check
// Employee submits GPS coordinates for check-in or check-out
// ============================================================

router.post(
  '/check',
  authMiddleware,
  rbacMiddleware(['EMPLOYEE', 'SITE_ADMIN']),
  async (req: Request, res: Response) => {
    try {
      // 1. Validate request body
      const parsed = checkEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const { projectId, deviceLat, deviceLng, eventType } = parsed.data;

      // 2. Get authenticated user ID from JWT (set by auth middleware)
      const userId = (req as any).user.id;

      // 3. Validate GPS and record the event
      const result = await validateAndRecordCheckEvent({
        userId,
        projectId,
        deviceLat,
        deviceLng,
        eventType,
      });

      // 4. Return appropriate status code
      const statusCode = result.success ? 201 : 403;
      return res.status(statusCode).json(result);
    } catch (error) {
      console.error('[CheckEvent] Error:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal server error during check event.',
      });
    }
  }
);

export default router;
