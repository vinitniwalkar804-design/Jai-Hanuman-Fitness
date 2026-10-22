import { Router } from 'express';
import { env } from '../config/env.js';

export const healthRouter = Router();

/**
 * Liveness endpoint used by the hosting platform and smoke tests.
 * Database readiness is added in the phase that introduces persistence.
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
