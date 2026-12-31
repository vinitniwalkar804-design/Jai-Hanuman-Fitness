import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env, allowedOrigins } from './config/env.js';
import { requestId } from './middleware/requestId.middleware.js';
import { sanitizeRequest } from './middleware/sanitize.middleware.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.middleware.js';
import { healthRouter } from './routes/health.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { branchRouter } from './routes/branch.routes.js';
import { trainerRouter } from './routes/trainer.routes.js';
import { planRouter } from './routes/plan.routes.js';
import { memberRouter } from './routes/member.routes.js';
import { subscriptionRouter } from './routes/subscription.routes.js';
import { paymentRouter } from './routes/payment.routes.js';
import { attendanceRouter } from './routes/attendance.routes.js';
import { trainingRouter } from './routes/training.routes.js';
import { chatRouter } from './routes/chat.routes.js';
import { notificationRouter } from './routes/notification.routes.js';
import { analyticsRouter } from './routes/analytics.routes.js';
import { webhookRouter } from './routes/webhook.routes.js';

/**
 * Builds the Express application.
 *
 * Kept free of listening logic so tests can exercise it with Supertest.
 */
export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');

  if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
  }

  if (env.NODE_ENV === 'production') {
    app.use((req, res, next) => {
      const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();

      if (!forwardedProto || ['https', 'wss'].includes(forwardedProto)) {
        next();
        return;
      }

      const host = req.header('host');
      if (!host) {
        next();
        return;
      }

      res.redirect(308, `https://${host}${req.originalUrl}`);
    });
  }

  app.use(requestId);
  app.use(
    helmet({
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  // Webhook must use raw body before JSON/sanitize
  app.use('/api/v1/webhooks', webhookRouter);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(sanitizeRequest);

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/branches', branchRouter);
  app.use('/api/v1/trainers', trainerRouter);
  app.use('/api/v1/plans', planRouter);
  app.use('/api/v1/members', memberRouter);
  app.use('/api/v1/subscriptions', subscriptionRouter);
  app.use('/api/v1/payments', paymentRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/training', trainingRouter);
  app.use('/api/v1/chat', chatRouter);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/analytics', analyticsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
