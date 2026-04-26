// ============================================================
// FIELDMATE BETA 1 — WebSocket Server (Socket.io)
// Multi-Tenant room isolation with JWT auth
// ============================================================

import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'fieldmate-dev-secret';

// ============================================================
// SOCKET.IO INSTANCE (singleton)
// ============================================================

let io: Server | null = null;

// ============================================================
// JWT PAYLOAD (mirrors auth middleware)
// ============================================================

interface SocketUser {
  id: string;
  email: string;
  role: string;
  ownerId?: string;
  employeeId?: string;
}

// ============================================================
// ROOM NAMING CONVENTIONS
// ============================================================

function tenantRoom(ownerId: string): string {
  return `tenant_${ownerId}`;
}

const SUPER_ADMIN_ROOM = 'superadmin_dashboard';

// ============================================================
// INITIALIZE WEBSOCKET SERVER
// Called once from index.ts with the HTTP server instance
// ============================================================

export function initWebSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
    maxHttpBufferSize: 1e6, // 1MB max payload per message
  });

  // --------------------------------------------------------
  // AUTH MIDDLEWARE — Validate JWT before socket connection
  // --------------------------------------------------------

  io.use((socket: Socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace('Bearer ', '');

    if (!token) {
      return next(new Error('Authentication required — provide JWT token'));
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as SocketUser;
      (socket as any).user = decoded;
      next();
    } catch {
      next(new Error('Invalid or expired authentication token'));
    }
  });

  // --------------------------------------------------------
  // CONNECTION HANDLER — Join tenant-isolated rooms
  // --------------------------------------------------------

  io.on('connection', (socket: Socket) => {
    const user: SocketUser = (socket as any).user;

    console.log(
      `[WS] Connected: ${user.email} (${user.role}) — Socket: ${socket.id}`
    );

    // --- Room assignment based on role ---
    if (user.role === 'SUPER_ADMIN') {
      // Super Admin gets the global firehose room
      socket.join(SUPER_ADMIN_ROOM);
      console.log(`[WS] ${user.email} joined ${SUPER_ADMIN_ROOM}`);

      // Confirm connection
      socket.emit('connected', {
        room: SUPER_ADMIN_ROOM,
        message: 'Connected to Super Admin dashboard firehose',
      });
    } else if (user.ownerId) {
      // All tenant users join their owner's room
      const room = tenantRoom(user.ownerId);
      socket.join(room);
      console.log(`[WS] ${user.email} joined ${room}`);

      socket.emit('connected', {
        room,
        role: user.role,
        message: `Connected to tenant dashboard`,
      });
    } else {
      // Edge case: user has no ownerId and isn't super admin
      socket.emit('error', { message: 'No tenant context available' });
      socket.disconnect(true);
      return;
    }

    // --- Client-side event listeners ---

    // Heartbeat / ping-pong for custom keep-alive
    socket.on('ping_custom', () => {
      socket.emit('pong_custom', { timestamp: Date.now() });
    });

    // Disconnect logging
    socket.on('disconnect', (reason) => {
      console.log(
        `[WS] Disconnected: ${user.email} — Reason: ${reason}`
      );
    });
  });

  console.log('🔌 WebSocket server initialized (Socket.io)');
  return io;
}

// ============================================================
// EVENT EMITTERS — Called from services/controllers
// ============================================================

/**
 * Emit an event to all users in a specific tenant room.
 * Used for: check-ins, check-outs, live TV updates, payroll status.
 */
export function emitToTenantRoom(
  ownerId: string,
  event: string,
  data: any
): void {
  if (!io) return;

  const room = tenantRoom(ownerId);
  io.to(room).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });

  // Also emit to Super Admin firehose (anonymized / labeled)
  io.to(SUPER_ADMIN_ROOM).emit('firehose', {
    event,
    ownerId,
    data,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Emit when an employee checks in.
 * Sent to tenant room + super admin firehose.
 */
export function emitCheckIn(
  ownerId: string,
  payload: {
    employeeId: string;
    employeeName: string;
    projectId: string;
    projectName: string;
    distanceMeters: number;
    validation: string;
  }
): void {
  emitToTenantRoom(ownerId, 'employee_checked_in', payload);
}

/**
 * Emit when an employee checks out.
 */
export function emitCheckOut(
  ownerId: string,
  payload: {
    employeeId: string;
    employeeName: string;
    projectId: string;
    projectName: string;
    hoursWorked: number;
  }
): void {
  emitToTenantRoom(ownerId, 'employee_checked_out', payload);
}

/**
 * Emit when Live Site TV content is updated.
 */
export function emitLiveTvUpdate(
  ownerId: string,
  payload: {
    projectId: string;
    fileName: string;
    uploadedBy: string;
  }
): void {
  emitToTenantRoom(ownerId, 'live_tv_updated', payload);
}

/**
 * Emit payroll status change.
 */
export function emitPayrollUpdate(
  ownerId: string,
  payload: {
    payrollRunId: string;
    status: string;
    totalGross?: number;
    totalNet?: number;
  }
): void {
  emitToTenantRoom(ownerId, 'payroll_status_changed', payload);
}

/**
 * Emit directly to Super Admin room only.
 */
export function emitToSuperAdmin(event: string, data: any): void {
  if (!io) return;
  io.to(SUPER_ADMIN_ROOM).emit(event, {
    ...data,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Get connected socket count (for monitoring).
 */
export function getConnectionStats(): {
  totalConnections: number;
  rooms: Map<string, number>;
} {
  if (!io) return { totalConnections: 0, rooms: new Map() };

  const rooms = new Map<string, number>();
  for (const [roomName, sockets] of io.sockets.adapter.rooms) {
    // Skip individual socket rooms (socket.id === room name)
    if (!sockets.has(roomName)) {
      rooms.set(roomName, sockets.size);
    }
  }

  return {
    totalConnections: io.sockets.sockets.size,
    rooms,
  };
}
