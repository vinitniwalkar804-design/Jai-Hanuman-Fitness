import type { MongoMemoryServer } from 'mongodb-memory-server';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import {
  OtpRecordModel,
  PasswordResetTokenModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

const app = createApp();
const PASSWORD = 'Password123';
const NEW_PASSWORD = 'NewPassword456';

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

function uniqueEmail(prefix = 'member'): string {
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

function latestResetToken(): string {
  const outbox = getMockOutbox();
  const message = outbox[outbox.length - 1]?.message.text ?? '';
  const match = /token=([A-Za-z0-9_-]+)/.exec(message);

  if (!match?.[1]) {
    throw new Error('Reset token was not found in the mock outbox.');
  }

  return match[1];
}

async function registerUser(
  options: { email?: string; password?: string; fullName?: string } = {},
): Promise<{ email: string; password: string; response: request.Response }> {
  const email = options.email ?? uniqueEmail();
  const password = options.password ?? PASSWORD;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      fullName: options.fullName ?? 'Test Member',
      email,
      password,
    });

  return { email, password, response };
}

async function registerAndVerify(
  options: { email?: string; password?: string } = {},
): Promise<{ email: string; password: string }> {
  const { email, password, response } = await registerUser(options);

  if (response.status !== 201) {
    throw new Error(`Registration failed: ${JSON.stringify(response.body)}`);
  }

  const code = latestVerificationCode();
  const verifyResponse = await request(app).post('/api/v1/auth/verify-email').send({ email, code });

  if (verifyResponse.status !== 200) {
    throw new Error(`Verification failed: ${JSON.stringify(verifyResponse.body)}`);
  }

  return { email, password };
}

async function loginUser(email: string, password = PASSWORD): Promise<request.Response> {
  return request(app).post('/api/v1/auth/login').send({ email, password });
}

async function createSessionForRole(role: UserRole): Promise<{
  email: string;
  accessToken: string;
  refreshCookie: string;
}> {
  const { email, password } = await registerAndVerify({ email: uniqueEmail(role) });

  if (role !== 'member') {
    await UserModel.updateOne({ email }, { $set: { role } });
  }

  const response = await loginUser(email, password);
  expect(response.status).toBe(200);

  const refreshCookie = cookieHeader(response);

  return {
    email,
    accessToken: response.body.data.accessToken as string,
    refreshCookie,
  };
}

function cookieHeader(response: request.Response): string {
  const setCookie = response.headers['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const refresh = cookies.find((value) => value.startsWith(`${env.REFRESH_COOKIE_NAME}=`));

  if (!refresh) {
    throw new Error('Refresh cookie was not set.');
  }

  return refresh.split(';')[0] ?? refresh;
}

describe('POST /api/v1/auth/register', () => {
  it('creates an unverified member and sends a verification code', async () => {
    const { email, response } = await registerUser({
      email: '  Mixed.Case@Example.com ',
      fullName: '  Asha Verma  ',
    });

    expect(response.status).toBe(201);
    expect(response.body.data.user).toMatchObject({
      fullName: 'Asha Verma',
      email: 'mixed.case@example.com',
      role: 'member',
      isActive: true,
      isEmailVerified: false,
    });
    expect(response.body.data.emailVerificationSent).toBe(true);
    expect(response.body.data.devCode).toBeUndefined();
    expect(getMockOutbox()).toHaveLength(1);
    expect(getMockOutbox()[0]?.message.to).toBe(email.trim().toLowerCase());
    expect(JSON.stringify(response.body)).not.toMatch(
      /passwordHash|passwordChangedAt|failedLoginAttempts|lockedUntil|codeHash/i,
    );
  });

  it('rejects duplicate normalized emails', async () => {
    await registerUser({ email: 'Duplicate@Example.com' });
    const second = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Second Member',
      email: 'duplicate@example.com',
      password: PASSWORD,
    });

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('EMAIL_IN_USE');
  });

  it('rejects missing fields, weak passwords and a client-supplied role', async () => {
    const missing = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'x@example.com' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const weak = await registerUser({ password: 'short' });
    expect(weak.response.status).toBe(400);

    const roleInjection = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Sneaky User',
        email: uniqueEmail('sneaky'),
        password: PASSWORD,
        role: 'admin',
      });
    expect(roleInjection.status).toBe(400);
    expect(roleInjection.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('email verification and login', () => {
  it('verifies a code once and allows login with the correct password', async () => {
    const { email, response } = await registerUser();
    expect(response.status).toBe(201);
    const code = latestVerificationCode();

    const verified = await request(app).post('/api/v1/auth/verify-email').send({ email, code });
    expect(verified.status).toBe(200);
    expect(verified.body.data.user.isEmailVerified).toBe(true);

    const reused = await request(app).post('/api/v1/auth/verify-email').send({ email, code });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('OTP_INVALID');

    const loginResponse = await loginUser(email);
    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body.data.accessToken).toEqual(expect.any(String));
    expect(loginResponse.body.data.user.role).toBe('member');
    expect(cookieHeader(loginResponse)).toContain(`${env.REFRESH_COOKIE_NAME}=`);
    expect(JSON.stringify(loginResponse.body)).not.toMatch(
      /passwordHash|passwordChangedAt|failedLoginAttempts|lockedUntil|tokenHash/i,
    );
  });

  it('rejects an incorrect password without revealing the account', async () => {
    const { email } = await registerAndVerify();

    const wrong = await loginUser(email, 'WrongPassword999');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknown = await loginUser(uniqueEmail('unknown'), PASSWORD);
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toEqual(wrong.body.error);
  });

  it('refuses login before email verification', async () => {
    const { email } = await registerUser();

    const response = await loginUser(email);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('rejects disabled accounts and locks out repeated failures', async () => {
    const disabled = await registerAndVerify();
    await UserModel.updateOne({ email: disabled.email }, { $set: { isActive: false } });

    const disabledLogin = await loginUser(disabled.email);
    expect(disabledLogin.status).toBe(403);
    expect(disabledLogin.body.error.code).toBe('ACCOUNT_DISABLED');

    const locked = await registerAndVerify();
    for (let attempt = 0; attempt < env.MAX_LOGIN_ATTEMPTS; attempt += 1) {
      const response = await loginUser(locked.email, 'WrongPassword999');
      expect(response.status).toBe(401);
    }

    const afterLock = await loginUser(locked.email);
    expect(afterLock.status).toBe(429);
    expect(afterLock.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('enforces OTP expiry, attempt limits and single-use consumption', async () => {
    const expired = await registerUser();
    latestVerificationCode();
    await OtpRecordModel.updateMany(
      { identifier: expired.email },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    );

    const expiredResponse = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: expired.email, code: '000000' });
    expect(expiredResponse.status).toBe(400);
    expect(expiredResponse.body.error.code).toBe('OTP_EXPIRED');

    const limited = await registerUser();
    const correctCode = latestVerificationCode();
    const wrongCode = correctCode === '999999' ? '888888' : '999999';

    for (let attempt = 0; attempt < env.OTP_MAX_ATTEMPTS; attempt += 1) {
      const wrong = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({ email: limited.email, code: wrongCode });
      expect(wrong.status).toBe(400);
    }

    const exhausted = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: limited.email, code: correctCode });
    expect(exhausted.status).toBe(429);
    expect(exhausted.body.error.code).toBe('OTP_MAX_ATTEMPTS_EXCEEDED');
  });

  it('throttles verification resends without revealing whether an account exists', async () => {
    const { email } = await registerUser();
    expect(getMockOutbox()).toHaveLength(1);

    const resend = await request(app).post('/api/v1/auth/resend-verification').send({ email });
    expect(resend.status).toBe(202);
    expect(getMockOutbox()).toHaveLength(1);

    const unknown = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: uniqueEmail('missing') });
    expect(unknown.status).toBe(202);
    expect(unknown.body.data).toEqual(resend.body.data);
    expect(getMockOutbox()).toHaveLength(1);
  });
});

describe('protected routes and roles', () => {
  it('rejects missing, malformed, expired and wrong-issuer access tokens', async () => {
    const { accessToken } = await createSessionForRole('member');
    const user = await UserModel.findOne({ role: 'member' }).orFail();

    const missing = await request(app).get('/api/v1/auth/me');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('AUTH_REQUIRED');

    const malformed = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not-a-token');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('TOKEN_INVALID');

    const expiredToken = jwt.sign(
      {
        role: 'member',
        tokenType: 'access',
        exp: Math.floor(Date.now() / 1_000) - 10,
      },
      env.JWT_SECRET,
      {
        algorithm: 'HS256',
        subject: user._id.toString(),
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      },
    );
    const expired = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');

    const wrongIssuerToken = jwt.sign({ role: 'member', tokenType: 'access' }, env.JWT_SECRET, {
      algorithm: 'HS256',
      subject: user._id.toString(),
      issuer: 'someone-else',
      audience: env.JWT_AUDIENCE,
    });
    const wrongIssuer = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${wrongIssuerToken}`);
    expect(wrongIssuer.status).toBe(401);

    const valid = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(valid.status).toBe(200);
    expect(valid.body.data.user.email).toBe(user.email);
  });

  it('reloads account state for every request', async () => {
    const { email, accessToken } = await createSessionForRole('member');
    await UserModel.updateOne({ email }, { $set: { isActive: false } });

    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('enforces role authorization server-side and denies by default', async () => {
    const member = await createSessionForRole('member');
    const trainer = await createSessionForRole('trainer');
    const admin = await createSessionForRole('admin');

    const memberResponse = await request(app)
      .get('/api/v1/auth/admin/status')
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberResponse.status).toBe(403);
    expect(memberResponse.body.error.code).toBe('FORBIDDEN');

    const trainerResponse = await request(app)
      .get('/api/v1/auth/admin/status')
      .set('Authorization', `Bearer ${trainer.accessToken}`);
    expect(trainerResponse.status).toBe(403);

    const adminResponse = await request(app)
      .get('/api/v1/auth/admin/status')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.body.data.role).toBe('admin');
  });

  it('prevents a member from changing their own role through profile updates', async () => {
    const { accessToken } = await createSessionForRole('member');

    const attempt = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ fullName: 'Updated Member', role: 'admin' });
    expect(attempt.status).toBe(400);
    expect(attempt.body.error.code).toBe('VALIDATION_ERROR');

    const valid = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ fullName: 'Updated Member' });
    expect(valid.status).toBe(200);
    expect(valid.body.data.user).toMatchObject({ fullName: 'Updated Member', role: 'member' });
  });
});

describe('PATCH /api/v1/auth/me profile updates', () => {
  it('sets, updates and clears the phone number consistently', async () => {
    const member = await createSessionForRole('member');
    const other = await createSessionForRole('member');
    const patch = (token: string, body: Record<string, unknown>) =>
      request(app).patch('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).send(body);

    const created = await patch(member.accessToken, { phone: '+919876543210' });
    expect(created.status).toBe(200);
    expect(created.body.data.user.phone).toBe('+919876543210');

    const updated = await patch(member.accessToken, { phone: '+919876543211' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.user.phone).toBe('+919876543211');

    const invalid = await patch(member.accessToken, { phone: '12345' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const duplicate = await patch(other.accessToken, { phone: '+919876543211' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('PHONE_IN_USE');

    const cleared = await patch(member.accessToken, { phone: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.user.phone).toBeNull();
    expect(await UserModel.exists({ email: member.email, phone: { $exists: true } })).toBeNull();

    const clearedAgain = await patch(other.accessToken, { phone: null });
    expect(clearedAgain.status).toBe(200);
    expect(clearedAgain.body.data.user.phone).toBeNull();

    const restored = await patch(member.accessToken, { phone: '+919876543210' });
    expect(restored.status).toBe(200);
    expect(restored.body.data.user.phone).toBe('+919876543210');
  });
});

describe('refresh tokens', () => {
  it('rotates refresh tokens and detects reuse of a revoked token', async () => {
    const { email } = await registerAndVerify();
    const loginResponse = await loginUser(email);
    expect(loginResponse.status).toBe(200);
    const originalCookie = cookieHeader(loginResponse);

    const firstRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', originalCookie);
    expect(firstRefresh.status).toBe(200);
    expect(firstRefresh.body.data.accessToken).toEqual(expect.any(String));
    const rotatedCookie = cookieHeader(firstRefresh);
    expect(rotatedCookie).not.toBe(originalCookie);

    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', originalCookie);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const familyRevoked = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookie);
    expect(familyRevoked.status).toBe(401);
  });

  it('rejects refresh without a cookie and after logout', async () => {
    const missing = await request(app).post('/api/v1/auth/refresh');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('REFRESH_TOKEN_MISSING');

    const { email } = await registerAndVerify();
    const loginResponse = await loginUser(email);
    const cookie = cookieHeader(loginResponse);

    const logoutResponse = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(logoutResponse.status).toBe(200);

    const afterLogout = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(afterLogout.status).toBe(401);
  });

  it('revokes the session family when an account is disabled', async () => {
    const { email } = await registerAndVerify();
    const loginResponse = await loginUser(email);
    const cookie = cookieHeader(loginResponse);

    await UserModel.updateOne({ email }, { $set: { isActive: false } });

    const refresh = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(refresh.status).toBe(403);
    expect(refresh.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('password reset', () => {
  it('returns the same generic response for known and unknown emails', async () => {
    const { email } = await registerAndVerify();
    clearMockOutbox();

    const known = await request(app).post('/api/v1/auth/forgot-password').send({ email });
    const unknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: uniqueEmail('unknown') });

    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body.data).toEqual(unknown.body.data);
    expect(getMockOutbox()).toHaveLength(1);
  });

  it('resets the password with a single-use expiring token', async () => {
    const { email } = await registerAndVerify();
    await request(app).post('/api/v1/auth/forgot-password').send({ email });
    const token = latestResetToken();

    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: NEW_PASSWORD });
    expect(reset.status).toBe(200);

    const oldPassword = await loginUser(email, PASSWORD);
    expect(oldPassword.status).toBe(401);

    const newPassword = await loginUser(email, NEW_PASSWORD);
    expect(newPassword.status).toBe(200);

    const reused = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'AnotherPass789' });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('rejects an expired reset token', async () => {
    const { email } = await registerAndVerify();
    await request(app).post('/api/v1/auth/forgot-password').send({ email });
    const token = latestResetToken();

    await PasswordResetTokenModel.updateMany(
      { usedAt: null },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    );

    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: NEW_PASSWORD });
    expect(reset.status).toBe(400);
    expect(reset.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('invalidates existing access tokens after a password reset', async () => {
    const { email } = await registerAndVerify();
    const loginResponse = await loginUser(email);
    const accessToken = loginResponse.body.data.accessToken as string;

    await request(app).post('/api/v1/auth/forgot-password').send({ email });
    const token = latestResetToken();
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await request(app).post('/api/v1/auth/reset-password').send({ token, password: NEW_PASSWORD });

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('TOKEN_INVALID');
  });
});
