// ============================================================
// FIELDMATE BETA 1 — Next.js Edge Middleware
// Route protection + RBAC redirect based on fm_role cookie
// Runs on Edge Runtime (zero cold start)
// ============================================================

import { NextRequest, NextResponse } from 'next/server';

// ── Route config ──────────────────────────────────────────────
const PUBLIC_ROUTES = ['/login', '/forgot-password', '/'];

const ROLE_MAP: Record<string, string> = {
  SUPER_ADMIN:  '/dashboard/superadmin',
  OWNER:        '/dashboard/owner',
  ADMIN:        '/dashboard/owner',
  SITE_ADMIN:   '/dashboard/owner',
  EMPLOYEE:     '/dashboard/employee',
};

const ROUTE_ROLES: Array<{ prefix: string; allowed: string[] }> = [
  { prefix: '/dashboard/superadmin', allowed: ['SUPER_ADMIN'] },
  { prefix: '/dashboard/owner',      allowed: ['OWNER', 'ADMIN', 'SITE_ADMIN'] },
  { prefix: '/dashboard/employee',   allowed: ['EMPLOYEE', 'OWNER', 'ADMIN', 'SITE_ADMIN'] },
];

// ── Middleware ────────────────────────────────────────────────
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip public routes and Next.js internals
  if (
    PUBLIC_ROUTES.includes(pathname) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/favicon')
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get('fm_token')?.value;
  const role  = request.cookies.get('fm_role')?.value;

  // Not authenticated → redirect to login
  if (!token || !role) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Check if role is allowed on this route
  const routeRule = ROUTE_ROLES.find((r) => pathname.startsWith(r.prefix));
  if (routeRule && !routeRule.allowed.includes(role)) {
    // Redirect to correct dashboard for this role
    const correctDash = ROLE_MAP[role] || '/login';
    return NextResponse.redirect(new URL(correctDash, request.url));
  }

  // If authenticated user hits root /dashboard, redirect to their home
  if (pathname === '/dashboard') {
    const home = ROLE_MAP[role] || '/login';
    return NextResponse.redirect(new URL(home, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
