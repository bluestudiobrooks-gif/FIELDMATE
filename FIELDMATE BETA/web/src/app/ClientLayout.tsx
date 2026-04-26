'use client';

// ============================================================
// FIELDMATE BETA 1 — Client Entry Point (Layout Wrapper)
// Initializes the WebSocket context for all children
// ============================================================

import React from 'react';
import { WebSocketProvider } from '@/context/WebSocketProvider';

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  return (
    <WebSocketProvider>
      {children}
    </WebSocketProvider>
  );
}
