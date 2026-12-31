import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import {
  createOpaqueToken,
  getAccessTokenTtlSeconds,
  hashOpaqueToken,
  signAccessToken,
  verifyAccessToken,
  AccessTokenVerificationError,
} from '../../src/utils/tokens.js';
import { parseDurationMs, parseDurationSeconds } from '../../src/utils/duration.js';
import {
  hashPassword,
  isStrongPassword,
  runDummyPasswordCheck,
  verifyPassword,
} from '../../src/utils/password.js';

describe('password utilities', () => {
  it('hashes passwords with bcrypt and verifies only the correct value', async () => {
    const hash = await hashPassword('Password123');

    expect(hash).not.toBe('Password123');
    expect(hash).toMatch(/^\$2[aby]\$/);
    await expect(verifyPassword('Password123', hash)).resolves.toBe(true);
    await expect(verifyPassword('Password124', hash)).resolves.toBe(false);
    await expect(runDummyPasswordCheck('Password123')).resolves.toBeUndefined();
  });

  it('enforces the documented password policy', () => {
    expect(isStrongPassword('Password123')).toBe(true);
    expect(isStrongPassword('short1')).toBe(false);
    expect(isStrongPassword('allletters')).toBe(false);
    expect(isStrongPassword('12345678')).toBe(false);
    expect(isStrongPassword('With Space1')).toBe(false);
    expect(isStrongPassword(`A1${'x'.repeat(71)}`)).toBe(false);
  });
});

describe('duration utilities', () => {
  it('parses supported units', () => {
    expect(parseDurationMs('15m')).toBe(900_000);
    expect(parseDurationMs('12h')).toBe(43_200_000);
    expect(parseDurationMs('7d')).toBe(604_800_000);
    expect(parseDurationSeconds('30s')).toBe(30);
    expect(() => parseDurationMs('nope')).toThrow('Invalid duration');
  });
});

describe('token utilities', () => {
  it('creates unique opaque tokens and hashes them deterministically', () => {
    const first = createOpaqueToken();
    const second = createOpaqueToken();

    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThan(40);
    expect(hashOpaqueToken(first)).toBe(hashOpaqueToken(first));
    expect(hashOpaqueToken(first)).not.toBe(hashOpaqueToken(second));
  });

  it('signs and verifies access tokens with issuer and audience', () => {
    const token = signAccessToken('507f1f77bcf86cd799439011', 'trainer');
    const payload = verifyAccessToken(token);

    expect(payload).toMatchObject({
      sub: '507f1f77bcf86cd799439011',
      role: 'trainer',
      tokenType: 'access',
      iss: env.JWT_ISSUER,
      aud: env.JWT_AUDIENCE,
    });
    expect(getAccessTokenTtlSeconds()).toBeGreaterThan(0);
  });

  it('rejects expired, tampered, wrong-secret and wrong-issuer tokens', () => {
    const expired = jwt.sign(
      { role: 'member', tokenType: 'access', exp: Math.floor(Date.now() / 1_000) - 5 },
      env.JWT_SECRET,
      {
        algorithm: 'HS256',
        subject: '507f1f77bcf86cd799439011',
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      },
    );

    expect(() => verifyAccessToken(expired)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_EXPIRED' }) as unknown as Error,
    );

    const valid = signAccessToken('507f1f77bcf86cd799439011', 'member');
    const tampered = `${valid.slice(0, -2)}ab`;
    expect(() => verifyAccessToken(tampered)).toThrow(AccessTokenVerificationError);

    const wrongSecret = jwt.sign({ role: 'member', tokenType: 'access' }, env.JWT_REFRESH_SECRET, {
      algorithm: 'HS256',
      subject: '507f1f77bcf86cd799439011',
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });
    expect(() => verifyAccessToken(wrongSecret)).toThrow(AccessTokenVerificationError);

    const wrongIssuer = jwt.sign({ role: 'member', tokenType: 'access' }, env.JWT_SECRET, {
      algorithm: 'HS256',
      subject: '507f1f77bcf86cd799439011',
      issuer: 'other',
      audience: env.JWT_AUDIENCE,
    });
    expect(() => verifyAccessToken(wrongIssuer)).toThrow(AccessTokenVerificationError);
  });
});
