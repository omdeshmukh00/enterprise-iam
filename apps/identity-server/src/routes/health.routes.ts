import { Router, Request, Response } from 'express';
import { checkDatabaseConnection } from '../config/database.js';
import { checkMongoHealth, checkPostgresHealth } from '../db/mongo.js';
import { getLastSyncAt } from '../db/syncManager.js';
import { getPendingSyncCount, ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { EmailService } from '../services/email.service.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { env } from '../config/env.js';

const router: Router = Router();
router.use(apiRateLimiter);

router.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    service: 'identity-server',
    status: 'healthy',
    version: env.APP_VERSION,
  });
});

/**
 * GET /api/health
 * Live status, latency, failover mode, and persistent sync telemetry for PostgreSQL + MongoDB.
 */
router.get('/api/health', async (req: Request, res: Response) => {
  const bypassCache = req.query.fresh === 'true' || req.query.fresh === '1';
  if (!bypassCache && ReadCache.isEnabled() && getPendingSyncCount() === 0) {
    const cached = ReadCache.get<{ statusCode: number; body: Record<string, unknown> }>(
      'system_health',
      'latest'
    );
    if (cached) {
      return res.status(cached.statusCode).json(cached.body);
    }
  }

  await ResilientStore.sync.ensureHydrated();

  const [postgres, mongodb] = await Promise.all([
    checkPostgresHealth(),
    checkMongoHealth(),
  ]);

  let pendingCount = getPendingSyncCount();
  if (postgres.healthy && pendingCount > 0) {
    const replayRes = await ResilientStore.sync.replayPending();
    pendingCount = replayRes.remaining;
  }

  const anyDatabaseHealthy = postgres.healthy || mongodb.healthy;
  const currentPrimary = postgres.healthy ? 'postgresql' : 'mongodb';
  const failoverMode = !postgres.healthy && mongodb.healthy;
  const statusCode = anyDatabaseHealthy ? 200 : 503;

  const body = {
    success: anyDatabaseHealthy,
    service: 'identity-server',
    version: env.APP_VERSION,
    status: postgres.healthy && mongodb.healthy ? 'healthy' : anyDatabaseHealthy ? 'degraded' : 'down',
    currentPrimary,
    failoverMode,
    pendingSyncCount: pendingCount,
    lastSyncAt: getLastSyncAt(),
    databases: {
      postgres,
      mongodb,
    },
    timestamp: new Date().toISOString(),
  };

  if (ReadCache.isEnabled() && anyDatabaseHealthy && pendingCount === 0) {
    ReadCache.set('system_health', 'latest', { statusCode, body }, 2500);
  }

  return res.status(statusCode).json(body);
});

router.get('/ready', async (_req: Request, res: Response) => {
  const isDbConnected = await checkDatabaseConnection();

  if (isDbConnected) {
    res.status(200).json({
      success: true,
      service: 'identity-server',
      status: 'ready',
      database: 'connected',
    });
  } else {
    res.status(503).json({
      success: false,
      service: 'identity-server',
      status: 'not_ready',
      database: 'disconnected',
    });
  }
});

router.get('/health/email', async (_req: Request, res: Response) => {
  if (env.NODE_ENV === 'production') {
    return res.status(403).json({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Email health check is disabled in production.',
      },
    });
  }

  const result = await EmailService.verifySmtpConnection();

  res.status(result.connected ? 200 : 503).json({
    success: result.connected,
    service: 'identity-server',
    smtpConnected: result.connected,
    message: result.message,
  });
});

export default router;
