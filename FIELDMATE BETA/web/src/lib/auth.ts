// ============================================================
// FIELDMATE BETA 1 — Auth Session Utilities
// JWT stored in httpOnly cookie, decoded client-side from
// the non-sensitive /api/me endpoint to avoid exposing secrets
// ============================================================

import { AuthUser } from '@/types/api';

const TOKEN_KEY = 'fm_token';
const USER_KEY = 'fm_user';

// ============================================================
// TOKEN STORAGE (sessionStorage — cleared on tab close)
// httpOnly cookie set by Next.js route handler for SSR access
// ============================================================

export function saveSession(token: string, user: AuthUser): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  // Also set a non-httpOnly cookie so middleware.ts can read role
  document.cookie = `fm_role=${user.role}; path=/; SameSite=Strict`;
  document.cookie = `fm_token=${token}; path=/; SameSite=Strict`;
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  document.cookie = 'fm_role=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  document.cookie = 'fm_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
}

export function isAuthenticated(): boolean {
  return !!getToken();
}

// ============================================================
// ROLE GUARDS
// ============================================================

export function hasRole(
  user: AuthUser | null,
  ...roles: AuthUser['role'][]
): boolean {
  if (!user) return false;
  return roles.includes(user.role);
}

export function requiresOwnerScope(user: AuthUser | null): boolean {
  return hasRole(user, 'OWNER', 'ADMIN', 'SITE_ADMIN');
}
