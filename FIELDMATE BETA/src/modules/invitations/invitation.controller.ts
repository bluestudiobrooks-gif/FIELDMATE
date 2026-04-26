// ============================================================
// FIELDMATE BETA 1 — Invitation Controller
// Endpoints for sending and accepting invites
// ============================================================

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import busboy from 'busboy';
import {
  createInvitation,
  verifyInvitationToken,
  acceptInvitationAndProvision,
} from './invitation.service';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { generateToken } from '../../middleware/auth';

const router = Router();

// ============================================================
// POST /api/v1/invitations
// Securely generates an invitation magic link
// ============================================================

const createInviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(['SUPER_ADMIN', 'OWNER', 'ADMIN', 'SITE_ADMIN', 'EMPLOYEE']),
});

router.post(
  '/',
  authMiddleware,
  rbacMiddleware(['SUPER_ADMIN', 'OWNER', 'ADMIN']),
  async (req: Request, res: Response) => {
    try {
      const parsed = createInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
      }

      const user = (req as any).user;

      const result = await createInvitation({
        email: parsed.data.email,
        role: parsed.data.role as any,
        inviterId: user.id,
        inviterRole: user.role,
        ownerId: user.ownerId, // Will be undefined for Super Admins
      });

      return res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      console.error('[Invitations] Create error:', error);
      // Return 403 for RBAC hierarchy violations specifically
      if (error.message.includes('Forbidden')) {
        return res.status(403).json({ success: false, message: error.message });
      }
      return res.status(400).json({ success: false, message: error.message });
    }
  }
);

// ============================================================
// GET /api/v1/invitations/verify
// Checks if token is valid without consuming it
// ============================================================

router.get('/verify', async (req: Request, res: Response) => {
  const { token } = req.query;
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ success: false, message: 'Token required.' });
  }

  try {
    const invite = await verifyInvitationToken(token);
    return res.status(200).json({
      success: true,
      data: {
        email: invite.email,
        role: invite.role,
      },
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error.message });
  }
});

// ============================================================
// POST /api/v1/invitations/accept
// Multipart form: Accepts token, user details, and profile photo
// ============================================================

router.post('/accept', async (req: Request, res: Response) => {
  try {
    const bb = busboy({ headers: req.headers, limits: { fileSize: 5 * 1024 * 1024 } }); // 5MB limit

    const formData: any = {};
    let fileStream: NodeJS.ReadableStream | undefined;
    let fileName: string | undefined;
    let mimeType: string | undefined;

    bb.on('field', (name, val) => {
      formData[name] = val;
    });

    bb.on('file', (name, file, info) => {
      if (name === 'photo') {
        fileStream = file;
        fileName = info.filename;
        mimeType = info.mimeType;
      } else {
        file.resume(); // Ignore other files
      }
    });

    bb.on('finish', async () => {
      try {
        // Basic validation
        if (!formData.token || !formData.password || !formData.firstName || !formData.lastName) {
          return res.status(400).json({ success: false, message: 'Missing required fields.' });
        }

        const result = await acceptInvitationAndProvision({
          rawToken: formData.token,
          firstName: formData.firstName,
          lastName: formData.lastName,
          passwordRaw: formData.password,
          emergencyName: formData.emergencyName || '',
          emergencyPhone: formData.emergencyPhone || '',
          emergencyRelation: formData.emergencyRelation || '',
          photoStream: fileStream,
          photoName: fileName,
          photoMimeType: mimeType,
        });

        // Auto-login the new user
        const token = generateToken({
          id: result.user.id,
          email: result.user.email,
          role: result.user.role,
          ownerId: result.user.ownerId || undefined,
          employeeId: result.user.employeeId || undefined,
        });

        return res.status(200).json({
          success: true,
          data: {
            user: {
              id: result.user.id,
              email: result.user.email,
              name: `${result.user.firstName} ${result.user.lastName}`,
              role: result.user.role,
              ownerId: result.user.ownerId,
            },
            token,
          },
        });
      } catch (err: any) {
        console.error('[Invitations] Accept error:', err);
        return res.status(400).json({ success: false, message: err.message });
      }
    });

    req.pipe(bb);
  } catch (error: any) {
    console.error('[Invitations] Parsing error:', error);
    return res.status(500).json({ success: false, message: 'Server error processing request.' });
  }
});

export default router;
