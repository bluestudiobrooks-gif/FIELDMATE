// ============================================================
// FIELDMATE BETA 1 — Express Application Bootstrap
// Phase 3: NAS storage, WebSockets, Maps, Dashboards
// ============================================================

import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';

// Route imports
import authRoutes from './modules/auth/auth.controller';
import invitationRoutes from './modules/invitations/invitation.controller';
import checkinRoutes from './modules/timekeeping/checkin.controller';
import payrollRoutes from './modules/payroll/payroll.controller';
import storageRoutes from './modules/storage/storage.controller';
import ownerDashboardRoutes from './modules/dashboard/owner.dashboard.controller';
import superAdminDashboardRoutes from './modules/dashboard/superadmin.dashboard.controller';
import stripeWebhooks from './modules/stripe-billing/stripe.webhooks';

// Infrastructure imports
import { globalErrorHandler } from './middleware/error-handler';
import { setupSwagger } from './config/swagger';
import { bootstrapStripe } from './config/stripe.bootstrap';
import { startPayrollWorker } from './workers/payroll.worker';
import { isRedisAvailable } from './config/redis';
import { initWebSocketServer } from './modules/websocket/websocket.server';

const app = express();
const PORT = process.env.PORT || 4000;

// Create HTTP server (required for Socket.io to share port)
const httpServer = http.createServer(app);

// ============================================================
// GLOBAL MIDDLEWARE
// ============================================================

// Security headers
app.use(helmet());

// CORS — allow mobile apps and admin dashboard
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
    credentials: true,
  })
);

// Rate limiting
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,                  // 100 requests per window
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Stripe webhooks need raw body — mount BEFORE json parser
app.use(
  '/api/v1/webhooks',
  express.raw({ type: 'application/json' }),
  (req, _res, next) => {
    (req as any).rawBody = req.body;
    next();
  },
  stripeWebhooks
);

// JSON body parser (after webhook route)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Compression
app.use(compression());

// ============================================================
// SWAGGER / OPENAPI DOCS
// ============================================================

setupSwagger(app);

// ============================================================
// API ROUTES
// ============================================================

// Health check
app.get('/api/v1/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'Fieldmate Beta 1',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// Authentication & Invitations
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/invitations', invitationRoutes);

// Timekeeping (GPS check-in/out)
app.use('/api/v1/timekeeping', checkinRoutes);

// Payroll (async via BullMQ)
app.use('/api/v1/payroll', payrollRoutes);

// NAS Storage & Live Site TV streaming
app.use('/api/v1/storage', storageRoutes);

// Dashboards
app.use('/api/v1/dashboard', ownerDashboardRoutes);
app.use('/api/v1/dashboard', superAdminDashboardRoutes);

// ============================================================
// GLOBAL ERROR HANDLER (must be LAST middleware)
// ============================================================

app.use(globalErrorHandler);

// ============================================================
// START SERVER + BACKGROUND SERVICES
// ============================================================

async function bootstrap() {
  // 1. Start HTTP server (Express + Socket.io share port)
  httpServer.listen(PORT, () => {
    console.log(`\n🏗️  Fieldmate Beta 1 API running on port ${PORT}`);
    console.log(`📍 Health: http://localhost:${PORT}/api/v1/health`);
    console.log(`📚 Docs:   http://localhost:${PORT}/api/v1/docs`);
  });

  // 2. Initialize WebSocket server (Socket.io on same HTTP server)
  initWebSocketServer(httpServer);
  console.log(`🔌 WebSocket: ws://localhost:${PORT}`);

  // 3. Start payroll worker (BullMQ) — only if Redis is available
  const redisOk = await isRedisAvailable();
  if (redisOk) {
    try {
      startPayrollWorker();
      console.log('⚙️  Payroll worker started (BullMQ + Redis)');
    } catch (err) {
      console.warn('⚠️  Payroll worker failed to start:', (err as Error).message);
    }
  } else {
    console.warn('⚠️  Redis unavailable — payroll worker disabled (sync fallback active)');
  }

  // 4. Bootstrap Stripe products/prices
  try {
    await bootstrapStripe();
  } catch (err) {
    console.warn('⚠️  Stripe bootstrap skipped:', (err as Error).message);
  }

  // 5. Log NAS mount status
  const nasMountPath = process.env.NAS_MOUNT_PATH || '/mnt/fieldmate-nas';
  const fs = await import('fs');
  if (fs.existsSync(nasMountPath)) {
    console.log(`💾 NAS mounted: ${nasMountPath}`);
  } else {
    console.warn(`⚠️  NAS not found at ${nasMountPath} — uploads will fail`);
  }
}

bootstrap().catch((err) => {
  console.error('❌ Bootstrap failed:', err);
  process.exit(1);
});

export default app;
