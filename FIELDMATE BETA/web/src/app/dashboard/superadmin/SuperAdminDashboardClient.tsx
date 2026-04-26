'use client';

// ============================================================
// FIELDMATE BETA 1 — Super Admin Dashboard Client
// Subscribes to the Super Admin Firehose to monitor platform-wide
// telemetry in real-time.
// ============================================================

import React, { useState } from 'react';
import { SuperAdminDashboardData } from '@/types/api';
import { useFirehose, useSocket } from '@/context/WebSocketProvider';

interface Props {
  initialData: SuperAdminDashboardData;
}

export default function SuperAdminDashboardClient({ initialData }: Props) {
  const { connected } = useSocket();
  const [data, setData] = useState<SuperAdminDashboardData>(initialData);
  const [liveEvents, setLiveEvents] = useState<string[]>([]);

  // ── Super Admin Firehose ────────────────────────────────────
  useFirehose((payload) => {
    // Keep a rolling log of the last 10 global events
    setLiveEvents((prev) => {
      const logMsg = `[${new Date(payload.timestamp).toLocaleTimeString()}] ${payload.event} @ Tenant: ${payload.ownerId}`;
      const updated = [logMsg, ...prev];
      return updated.slice(0, 10);
    });

    // Update real-time check-in counters if applicable
    if (payload.event === 'employee_checked_in') {
      setData((prev) => ({
        ...prev,
        activity: {
          ...prev.activity,
          checkInsToday: prev.activity.checkInsToday + 1,
        },
      }));
    }
  });

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>FieldMate Global Control Center</h1>
          <p style={styles.subtitle}>
            Firehose: {connected ? '🟢 Connected' : '🔴 Disconnected'} | NAS Mount:{' '}
            {data.storage.nas.isAccessible ? '✅ Active' : '❌ Offline'}
          </p>
        </div>
      </header>

      <div style={styles.grid}>
        {/* Platform Overview */}
        <div style={styles.card}>
          <h3>Platform Overview</h3>
          <ul style={styles.list}>
            <li style={styles.listItem}>
              <span>Total Tenants (Owners):</span> <strong>{data.platform.totalOwners}</strong>
            </li>
            <li style={styles.listItem}>
              <span>Total Users (All Roles):</span> <strong>{data.platform.totalUsers}</strong>
            </li>
            <li style={styles.listItem}>
              <span>Check-ins Today:</span> <strong>{data.activity.checkInsToday}</strong>
            </li>
            <li style={styles.listItem}>
              <span>WS Connections:</span> <strong>{data.websockets.totalConnections}</strong>
            </li>
          </ul>
        </div>

        {/* Storage Alerts */}
        <div style={styles.card}>
          <h3>Storage Alerts ( &gt;80% Quota )</h3>
          {data.storage.alerts.length === 0 ? (
            <p style={{ color: 'green' }}>All tenants within safe limits.</p>
          ) : (
            <ul style={styles.list}>
              {data.storage.alerts.map((alert, idx) => (
                <li key={idx} style={{ ...styles.listItem, color: 'red' }}>
                  <span>{alert.companyName}:</span>
                  <strong>{alert.percentUsed}% ({alert.usedGb}GB / {alert.quotaGb}GB)</strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Live Firehose Telemetry */}
        <div style={{ ...styles.card, gridColumn: 'span 2' }}>
          <h3>Global Event Firehose</h3>
          {liveEvents.length === 0 ? (
            <p style={{ color: '#888' }}>Waiting for platform activity...</p>
          ) : (
            <div style={styles.terminal}>
              {liveEvents.map((log, i) => (
                <div key={i} style={styles.terminalLine}>{log}</div>
              ))}
            </div>
          )}
        </div>

        {/* Tenant List */}
        <div style={{ ...styles.card, gridColumn: 'span 2' }}>
          <h3>Active Tenants</h3>
          <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #ccc' }}>
                <th>Company</th>
                <th>Status</th>
                <th>Users</th>
                <th>Projects</th>
                <th>Storage Used</th>
              </tr>
            </thead>
            <tbody>
              {data.owners.map((owner) => (
                <tr key={owner.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '0.5rem 0' }}>{owner.companyName}</td>
                  <td>{owner.status}</td>
                  <td>{owner.users}</td>
                  <td>{owner.projects}</td>
                  <td>{owner.storageUsedGb} GB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
}

// ── Basic Styles ──────────────────────────────────────────────
const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '2rem',
    fontFamily: 'sans-serif',
    backgroundColor: '#0a0a0a',
    minHeight: '100vh',
    color: '#eaeaea',
  },
  header: {
    marginBottom: '2rem',
  },
  title: { margin: 0, fontSize: '1.8rem', color: '#fff' },
  subtitle: { margin: '0.5rem 0 0 0', color: '#888', fontSize: '0.9rem' },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
    gap: '1.5rem',
  },
  card: {
    backgroundColor: '#1a1a1a',
    padding: '1.5rem',
    borderRadius: '8px',
    border: '1px solid #333',
  },
  list: { listStyle: 'none', padding: 0, margin: 0 },
  listItem: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '0.5rem 0',
    borderBottom: '1px solid #333',
  },
  terminal: {
    backgroundColor: '#000',
    padding: '1rem',
    borderRadius: '4px',
    fontFamily: 'monospace',
    color: '#0f0',
    height: '200px',
    overflowY: 'auto',
  },
  terminalLine: {
    marginBottom: '0.25rem',
  },
};
