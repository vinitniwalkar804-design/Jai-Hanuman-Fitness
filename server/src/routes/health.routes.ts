import { Router } from 'express';
import { getDatabaseReadiness } from '../config/database.js';
import { env } from '../config/env.js';

export const healthRouter = Router();

/**
 * Liveness endpoint. It only proves the process can serve HTTP; a database outage must not
 * cause the platform to restart the container.
 */
healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      service: env.APP_NAME,
      version: env.APP_VERSION,
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
});

/**
 * Readiness endpoint. Returns 503 until MongoDB can answer a ping, so traffic is not routed
 * to an instance that cannot serve database-backed requests.
 */
healthRouter.get('/ready', async (_req, res) => {
  const readiness = await getDatabaseReadiness();
  const timestamp = new Date().toISOString();

  if (!readiness.ready) {
    res.status(503).json({
      success: false,
      error: {
        code: 'NOT_READY',
        message: 'Service is not ready',
        details: {
          checks: {
            database: readiness.detail === 'not_configured' ? 'not_configured' : 'down',
          },
          timestamp,
        },
      },
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      status: 'ready',
      checks: { database: 'up' },
      databaseLatencyMs: readiness.latencyMs ?? null,
      timestamp,
    },
  });
});
