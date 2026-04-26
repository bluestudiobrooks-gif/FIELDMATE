// ============================================================
// FIELDMATE BETA 1 — Owner Dashboard Page
// Server component initial fetch + Client component real-time
// ============================================================

import React from 'react';
import OwnerDashboardClient from './OwnerDashboardClient';
import { cookies } from 'next/headers';
import { OwnerDashboardData, ApiResponse } from '@/types/api';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1';

// ── Server Component Data Fetching ──────────────────────────
async function getOwnerDashboardData(): Promise<OwnerDashboardData | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get('fm_token')?.value;
  if (!token) return null;

  try {
    const res = await fetch(`${API_BASE}/dashboard/owner`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store', // Always fresh for dashboard
    });

    if (!res.ok) {
      console.error('Failed to fetch owner dashboard data:', res.statusText);
      return null;
    }

    const json: ApiResponse<OwnerDashboardData> = await res.json();
    return json.success ? json.data : null;
  } catch (error) {
    console.error('Error fetching owner dashboard:', error);
    return null;
  }
}

export default async function OwnerDashboardPage() {
  const data = await getOwnerDashboardData();

  if (!data) {
    return (
      <div style={{ padding: '2rem', color: 'red' }}>
        <h2>Error Loading Dashboard</h2>
        <p>Could not load initial data. Please verify your connection or login again.</p>
      </div>
    );
  }

  return <OwnerDashboardClient initialData={data} />;
}
