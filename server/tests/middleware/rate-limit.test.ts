import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { errorHandler, notFound } from '../../src/middleware/errorHandler.js';
import {
  BoundedRateLimitStore,
  consumeChatEventLimit,
  createAuthRateLimiter,
} from '../../src/middleware/rateLimit.middleware.js';

function createLimitedApp(limit: number) {
  const app = express();
  app.use('/auth', createAuthRateLimiter({ windowMs: 60_000, limit }), (_req, res) => {
    res.status(200).json({ success: true, data: { ok: true } });
  });
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

describe('auth rate limiter', () => {
  it('returns the standard 429 envelope after the threshold', async () => {
    const app = createLimitedApp(2);

    const first = await request(app).post('/auth/login');
    const second = await request(app).post('/auth/login');
    const third = await request(app).post('/auth/login');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many authentication requests. Try again later.',
      },
    });
    expect(third.headers['retry-after']).toEqual(expect.any(String));
  });

  it('supports a custom rejection message (used by the webhook limiter)', async () => {
    const app = express();
    app.use(
      createAuthRateLimiter({
        windowMs: 60_000,
        limit: 1,
        message: 'Too many webhook requests. Try again later.',
      }),
      (_req, res) => {
        res.status(200).json({ success: true, data: { ok: true } });
      },
    );
    app.use(notFound);
    app.use(errorHandler);

    const first = await request(app).post('/webhooks/razorpay');
    const second = await request(app).post('/webhooks/razorpay');

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.body).toEqual({
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Too many webhook requests. Try again later.' },
    });
  });

  it('bounds stored keys and evicts the least recently seen identifier', () => {
    const store = new BoundedRateLimitStore(2);

    store.consume('first', 60_000, 5, 1_000);
    store.consume('second', 60_000, 5, 1_000);
    expect(store.size).toBe(2);

    store.consume('third', 60_000, 5, 2_000);

    expect(store.size).toBe(2);
    expect(store.consume('first', 60_000, 5, 3_000).count).toBe(1);
  });
});

describe('chat event rate limiter', () => {
  it('limits repeated join and read operations per user', () => {
    const userId = `socket-user-${Date.now()}`;

    for (let index = 0; index < env.RATE_LIMIT_CHAT_EVENT_MAX; index += 1) {
      expect(consumeChatEventLimit(userId, 'join')).toBe(true);
    }

    expect(consumeChatEventLimit(userId, 'join')).toBe(false);
    expect(consumeChatEventLimit(`${userId}-other`, 'join')).toBe(true);
    expect(consumeChatEventLimit(userId, 'read')).toBe(true);
  });
});
