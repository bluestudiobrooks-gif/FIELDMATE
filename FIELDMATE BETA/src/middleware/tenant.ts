// ============================================================
// FIELDMATE BETA 1 — Multi-Tenant Middleware
// Sets PostgreSQL RLS context on every request
// ============================================================

import { Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Injects the owner_id into the PostgreSQL session so RLS
 * policies can enforce tenant isolation automatically.
 *
 * For Super Admin requests, this middleware is skipped
 * (they use a BYPASSRLS database role).
 */
export async function tenantMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = (req as any).user;

  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // Super Admins bypass RLS — they use a separate DB connection
  if (user.role === 'SUPER_ADMIN') {
    return next();
  }

  const ownerId = user.ownerId;
  if (!ownerId) {
    res.status(403).json({ error: 'No tenant context available' });
    return;
  }

  try {
    // Set the RLS context variable for this request
    await prisma.$executeRawUnsafe(
      `SET app.current_owner_id = '${ownerId}'`
    );

    // Attach to request for downstream use
    (req as any).tenantId = ownerId;

    next();
  } catch (error) {
    console.error('[Tenant Middleware] Failed to set RLS context:', error);
    res.status(500).json({ error: 'Failed to establish tenant context' });
  }
}
