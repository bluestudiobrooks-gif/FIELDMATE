// ============================================================
// FIELDMATE BETA 1 — Auth Controller
// Express routes for authentication
// ============================================================

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { login, registerOwner, createInvitation, acceptInvitation } from './auth.service';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';

const router = Router();

// ============================================================
// POST /api/v1/auth/login
// ============================================================

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
    }

    const result = await login(parsed.data);
    const statusCode = result.success ? 200 : 401;
    return res.status(statusCode).json(result);
  } catch (error) {
    console.error('[Auth] Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error.' });
  }
});

// ============================================================
// POST /api/v1/auth/register
// ============================================================

const registerSchema = z.object({
  companyName: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional(),
  province: z.string().optional(),
});

router.post('/register', async (req: Request, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
    }

    const result = await registerOwner(parsed.data);
    return res.status(201).json({ success: true, data: result });
  } catch (error: any) {
    console.error('[Auth] Register error:', error);
    return res.status(400).json({ success: false, message: error.message });
  }
});

// ============================================================
// POST /api/v1/auth/invite
// Site Admin or Owner generates invitation token
// ============================================================

const inviteSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  role: z.enum(['ADMIN', 'SITE_ADMIN', 'EMPLOYEE']),
  hourlyRate: z.number().positive().optional(),
  province: z.string().optional(),
});

router.post(
  '/invite',
  authMiddleware,
  rbacMiddleware(['OWNER', 'SITE_ADMIN']),
  async (req: Request, res: Response) => {
    try {
      const parsed = inviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
      }

      const user = (req as any).user;
      const result = await createInvitation({
        ownerId: user.ownerId,
        invitedBy: user.id,
        ...parsed.data,
      });

      return res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      console.error('[Auth] Invite error:', error);
      return res.status(400).json({ success: false, message: error.message });
    }
  }
);

// ============================================================
// POST /api/v1/auth/accept-invite
// Employee accepts invitation and sets password
// ============================================================

const acceptSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
});

router.post('/accept-invite', async (req: Request, res: Response) => {
  try {
    const parsed = acceptSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
    }

    const result = await acceptInvitation(parsed.data.token, parsed.data.password);
    return res.status(200).json({ success: true, data: result });
  } catch (error: any) {
    console.error('[Auth] Accept invite error:', error);
    return res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
