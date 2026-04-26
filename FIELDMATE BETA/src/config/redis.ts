// ============================================================
// FIELDMATE BETA 1 — Redis Configuration
// Lazy connection factory for BullMQ + caching
// ============================================================

import IORedis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let _sharedConnection: IORedis | null = null;

/**
 * Get or create a shared Redis connection.
 * Lazy initialization — no connection until first call.
 */
export function getRedisConnection(): IORedis {
  if (!_sharedConnection) {
    _sharedConnection = new IORedis(REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
      retryStrategy: (times: number) => {
        if (times > 10) {
          console.error('[Redis] Max reconnection attempts reached');
          return null;
        }
        return Math.min(times * 200, 5000);
      },
    });

    _sharedConnection.on('connect', () => {
      console.log('📡 Redis connected');
    });

    _sharedConnection.on('error', (err) => {
      console.error('[Redis] Connection error:', err.message);
    });
  }
  return _sharedConnection;
}

/**
 * Create a new Redis connection for BullMQ workers/queues
 * (BullMQ requires separate connections)
 */
export function createRedisConnection(): IORedis {
  return new IORedis(REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
  });
}

/**
 * Test if Redis is reachable
 */
export async function isRedisAvailable(): Promise<boolean> {
  try {
    const conn = new IORedis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      lazyConnect: true,
      retryStrategy: () => null, // Don't retry
    });
    conn.on('error', () => {}); // Suppress unhandled error events
    await conn.connect();
    await conn.ping();
    conn.disconnect();
    return true;
  } catch {
    return false;
  }
}
