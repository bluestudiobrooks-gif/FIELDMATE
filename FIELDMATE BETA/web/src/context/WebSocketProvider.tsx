'use client';

// ============================================================
// FIELDMATE BETA 1 — WebSocket Context Provider
// Socket.io-client with JWT auth + tenant room isolation
// Auto-reconnects, exposes typed event subscriptions
// ============================================================

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { io, Socket } from 'socket.io-client';
import { getToken } from '@/lib/auth';
import {
  CheckInEvent,
  CheckOutEvent,
  LiveTvUpdatedEvent,
  FirehoseEvent,
} from '@/types/api';

// ============================================================
// EVENT MAP — typed socket events
// ============================================================

export interface SocketEventMap {
  employee_checked_in:   CheckInEvent;
  employee_checked_out:  CheckOutEvent;
  live_tv_updated:       LiveTvUpdatedEvent;
  payroll_status_changed: { payrollRunId: string; status: string; totalGross?: number };
  firehose:              FirehoseEvent;   // Super Admin only
  connected:             { room: string; message: string };
}

type SocketEventKey = keyof SocketEventMap;

// ============================================================
// CONTEXT INTERFACE
// ============================================================

interface WebSocketContextValue {
  socket:      Socket | null;
  connected:   boolean;
  room:        string | null;
  /** Subscribe to a typed socket event. Returns an unsubscribe fn. */
  on: <K extends SocketEventKey>(
    event: K,
    handler: (payload: SocketEventMap[K]) => void
  ) => () => void;
}

const WebSocketContext = createContext<WebSocketContextValue>({
  socket:    null,
  connected: false,
  room:      null,
  on: ()    => () => {},
});

// ============================================================
// PROVIDER
// ============================================================

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4100';

export function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const socketRef  = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [room,      setRoom]      = useState<string | null>(null);

  // ── Init socket on mount, clean up on unmount ─────────────
  useEffect(() => {
    const token = getToken();
    if (!token) return; // Not logged in — don't connect

    const socket = io(WS_URL, {
      auth:              { token },
      transports:        ['websocket'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      reconnectionAttempts: 10,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[WS] Connected:', socket.id);
      setConnected(true);
    });

    socket.on('connected', (payload: { room: string }) => {
      setRoom(payload.room);
    });

    socket.on('disconnect', (reason) => {
      console.warn('[WS] Disconnected:', reason);
      setConnected(false);
    });

    socket.on('connect_error', (err) => {
      console.error('[WS] Connection error:', err.message);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
      setRoom(null);
    };
  }, []);

  // ── Typed subscription helper ─────────────────────────────
  const on = useCallback(
    <K extends SocketEventKey>(
      event: K,
      handler: (payload: SocketEventMap[K]) => void
    ): (() => void) => {
      const socket = socketRef.current;
      if (!socket) return () => {};

      // Cast because socket.io's on() is loosely typed
      socket.on(event as string, handler as (...args: unknown[]) => void);
      return () => {
        socket.off(event as string, handler as (...args: unknown[]) => void);
      };
    },
    []
  );

  return (
    <WebSocketContext.Provider
      value={{ socket: socketRef.current, connected, room, on }}
    >
      {children}
    </WebSocketContext.Provider>
  );
}

// ============================================================
// PRIMARY HOOK
// ============================================================

export function useSocket() {
  return useContext(WebSocketContext);
}

// ============================================================
// CONVENIENCE EVENT HOOKS
// ============================================================

/** Subscribe to employee check-in events. */
export function useOnCheckIn(handler: (e: CheckInEvent) => void) {
  const { on } = useSocket();
  useEffect(() => on('employee_checked_in', handler), [on, handler]);
}

/** Subscribe to employee check-out events. */
export function useOnCheckOut(handler: (e: CheckOutEvent) => void) {
  const { on } = useSocket();
  useEffect(() => on('employee_checked_out', handler), [on, handler]);
}

/** Subscribe to Live TV content updates. */
export function useOnLiveTvUpdate(handler: (e: LiveTvUpdatedEvent) => void) {
  const { on } = useSocket();
  useEffect(() => on('live_tv_updated', handler), [on, handler]);
}

/** Subscribe to Super Admin firehose (all tenant events). */
export function useFirehose(handler: (e: FirehoseEvent) => void) {
  const { on } = useSocket();
  useEffect(() => on('firehose', handler), [on, handler]);
}
