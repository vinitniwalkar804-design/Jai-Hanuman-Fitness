import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AuditLogModel, UserModel } from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

const app = createApp();
const PASSWORD = 'Password123';
const REQUEST_ID = 'audit-test-request-1234';

let mongo: MongoMemoryServer;
let sequence = 0;

beforeAll(async () => {
  mongo = await startTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  clearMockOutbox();
});

afterAll(async () => {
  await stopTestDatabase(mongo);
});

function uniqueEmail(prefix = 'audit'): string {
  sequence += 1;
  return `${prefix}.${sequence}@example.com`;
}

function latestVerificationCode(): string {
  const outbox = getMockOutbox();
  const message = outbox[outbox.length - 1]?.message.text ?? '';
  const match = /code is (\d{6,8})/.exec(message);

  if (!match?.[1]) {
    throw new Error('Verification code was not found in the mock outbox.');
  }

  return match[1];
}

async function createVerifiedUser(): Promise<string> {
  const email = uniqueEmail();

  const registered = await request(app)
    .post('/api/v1/auth/register')
    .set('X-Request-Id', REQUEST_ID)
    .send({ fullName: 'Audit Member', email, password: PASSWORD });
  expect(registered.status).toBe(201);

  const verified = await request(app)
    .post('/api/v1/auth/verify-email')
    .set('X-Request-Id', REQUEST_ID)
    .send({ email, code: latestVerificationCode() });
  expect(verified.status).toBe(200);

  return email;
}

describe('auth audit logging', () => {
  it('records registration, verification and login without secrets', async () => {
    const email = await createVerifiedUser();
    const user = await UserModel.findOne({ email }).orFail();

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', REQUEST_ID)
      .send({ email, password: PASSWORD });
    expect(login.status).toBe(200);

    const events = await AuditLogModel.find({ actor: user._id }).lean();

    expect(new Set(events.map((event) => event.action))).toEqual(
      new Set(['auth.register', 'auth.email_verified', 'auth.login_succeeded']),
    );

    for (const event of events) {
      expect(event.outcome).toBe('success');
      expect(event.actorRole).toBe('member');
      expect(event.requestId).toBe(REQUEST_ID);
      expect(event.ipHash).toEqual(expect.any(String));
    }

    const serialised = JSON.stringify(events);
    expect(serialised).not.toMatch(/Password123|codeHash|passwordHash|tokenHash|refreshToken/i);
  });

  it('records failed and locked logins with a safe reason', async () => {
    const email = await createVerifiedUser();
    const user = await UserModel.findOne({ email }).orFail();

    const failed = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', REQUEST_ID)
      .send({ email, password: 'WrongPassword999' });
    expect(failed.status).toBe(401);

    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: uniqueEmail('unknown'), password: PASSWORD });
    expect(unknown.status).toBe(401);

    const failedEvents = await AuditLogModel.find({ action: 'auth.login_failed' })
      .sort({ createdAt: 1 })
      .lean();

    expect(failedEvents).toHaveLength(2);
    expect(failedEvents[0]).toMatchObject({
      actor: user._id,
      actorRole: 'member',
      outcome: 'failure',
      severity: 'warning',
      metadata: { reason: 'invalid_credentials' },
      requestId: REQUEST_ID,
    });
    expect(failedEvents[1]?.actor).toBeUndefined();
    expect(failedEvents[1]?.metadata).toEqual({ reason: 'invalid_credentials' });
  });

  it('records refresh-token reuse as a critical event', async () => {
    const email = await createVerifiedUser();

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', REQUEST_ID)
      .send({ email, password: PASSWORD });
    expect(login.status).toBe(200);

    const refreshCookie = cookieHeader(login);
    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie);
    expect(refreshed.status).toBe(200);

    const reused = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie)
      .set('X-Request-Id', REQUEST_ID);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const event = await AuditLogModel.findOne({
      action: 'auth.refresh_reuse_detected',
    }).lean();

    expect(event).toMatchObject({
      outcome: 'failure',
      severity: 'critical',
      metadata: { reason: 'revoked_token_reused' },
      requestId: REQUEST_ID,
    });
    expect(event?.actor).toBeDefined();
  });
});

function cookieHeader(response: request.Response): string {
  const setCookie = response.headers['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const refresh = cookies[0];

  if (!refresh) {
    throw new Error('Refresh cookie was not set.');
  }

  return refresh.split(';')[0] ?? refresh;
}
