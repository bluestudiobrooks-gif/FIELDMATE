// ============================================================
// FIELDMATE BETA 1 — Super Admin Dashboard Page
// Server component initial fetch for platform-wide metrics
// ============================================================

import React from 'react';
import SuperAdminDashboardClient from './SuperAdminDashboardClient';
import { cookies } from 'next/headers';
import { SuperAdminDashboardData, ApiResponse } from '@/types/api';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1';

// ── Server Component Data Fetching ──────────────────────────
async function getSuperAdminData(): Promise<SuperAdminDashboardData | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get('fm_token')?.value;
  if (!token) return null;

  try {
    const res = await fetch(`${API_BASE}/dashboard/superadmin`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      console.error('Failed to fetch super admin dashboard data:', res.statusText);
      return null;
    }

    const json: ApiResponse<SuperAdminDashboardData> = await res.json();
    return json.success ? json.data : null;
  } catch (error) {
    console.error('Error fetching super admin dashboard:', error);
    return null;
  }
}

export default async function SuperAdminDashboardPage() {
  const data = await getSuperAdminData();

  if (!data) {
    return (
      <div style={{ padding: '2rem', color: 'red' }}>
        <h2>Access Denied or Error Loading Data</h2>
        <p>Ensure you have Super Admin privileges and the backend is reachable.</p>
      </div>
    );
  }

  return <SuperAdminDashboardClient initialData={data} />;
}
