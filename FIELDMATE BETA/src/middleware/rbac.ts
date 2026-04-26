// ============================================================
// FIELDMATE BETA 1 — RBAC Middleware
// Role-Based Access Control guard
// ============================================================

import { Request, Response, NextFunction } from 'express';

type AllowedRole = 'SUPER_ADMIN' | 'OWNER' | 'ADMIN' | 'SITE_ADMIN' | 'EMPLOYEE';

/**
 * Creates a middleware that restricts access to specific roles.
 * Usage: rbacMiddleware(['OWNER', 'ADMIN'])
 */
export function rbacMiddleware(allowedRoles: AllowedRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as any).user;

    if (!user) {
      res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
      return;
    }

    if (!allowedRoles.includes(user.role as AllowedRole)) {
      res.status(403).json({
        success: false,
        message: `Access denied. Required roles: ${allowedRoles.join(', ')}`,
      });
      return;
    }

    next();
  };
}
