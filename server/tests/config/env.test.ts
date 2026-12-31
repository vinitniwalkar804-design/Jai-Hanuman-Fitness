import { afterEach, describe, expect, it, vi } from 'vitest';

async function importEnvironment(overrides: Record<string, string>) {
  vi.resetModules();

  for (const [key, value] of Object.entries(overrides)) {
    vi.stubEnv(key, value);
  }

  return import('../../src/config/env.js');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('environment configuration', () => {
  it('applies safe database defaults outside production', async () => {
    const { env } = await importEnvironment({
      NODE_ENV: 'development',
      MONGODB_URI: '',
      MONGODB_DB_NAME: '',
      MONGODB_SERVER_SELECTION_TIMEOUT_MS: '',
    });

    expect(env.MONGODB_URI).toBe('');
    expect(env.MONGODB_DB_NAME).toBe('');
    expect(env.MONGODB_SERVER_SELECTION_TIMEOUT_MS).toBe(10_000);
  });

  it('requires MONGODB_URI in production', async () => {
    await expect(importEnvironment({ NODE_ENV: 'production', MONGODB_URI: '' })).rejects.toThrow(
      'MONGODB_URI: is required in production',
    );
  });

  it('rejects non-MongoDB connection strings', async () => {
    await expect(
      importEnvironment({
        NODE_ENV: 'development',
        MONGODB_URI: 'https://cluster.example.com/jhf',
      }),
    ).rejects.toThrow('must start with mongodb:// or mongodb+srv://');
  });

  it('rejects server selection timeouts outside the supported range', async () => {
    await expect(
      importEnvironment({
        NODE_ENV: 'development',
        MONGODB_URI: '',
        MONGODB_SERVER_SELECTION_TIMEOUT_MS: '1',
      }),
    ).rejects.toThrow('MONGODB_SERVER_SELECTION_TIMEOUT_MS');
  });

  const productionJwtSecret = 'a'.repeat(48);
  const validProductionEnvironment: Record<string, string> = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.mongodb.net/jhf',
    CORS_ORIGINS: 'https://client.example.com,https://admin.example.com',
    TRUST_PROXY: '1',
    BCRYPT_SALT_ROUNDS: '12',
    JWT_SECRET: productionJwtSecret,
    JWT_REFRESH_SECRET: 'b'.repeat(48),
    COOKIE_SECURE: 'true',
    COOKIE_SAME_SITE: 'none',
    OTP_HASH_SECRET: 'c'.repeat(48),
    PASSWORD_RESET_URL_BASE: 'https://client.example.com/reset-password',
    MAIL_MODE: 'brevo',
    BREVO_API_KEY: 'brevo-api-key-value',
    BREVO_API_URL: 'https://api.brevo.com/v3/smtp/email',
    MAIL_FROM_EMAIL: 'noreply@gym.example.org',
  };

  it('accepts a complete production configuration', async () => {
    const { env } = await importEnvironment(validProductionEnvironment);

    expect(env.NODE_ENV).toBe('production');
    expect(env.CORS_ORIGINS).toBe('https://client.example.com,https://admin.example.com');
  });

  it('rejects wildcard CORS origins in production', async () => {
    await expect(
      importEnvironment({ ...validProductionEnvironment, CORS_ORIGINS: '*' }),
    ).rejects.toThrow('CORS_ORIGINS');
  });

  it('rejects localhost CORS origins in production', async () => {
    await expect(
      importEnvironment({
        ...validProductionEnvironment,
        CORS_ORIGINS: 'http://localhost:5173',
      }),
    ).rejects.toThrow('CORS_ORIGINS');
  });

  it('requires a trusted proxy in production', async () => {
    await expect(
      importEnvironment({ ...validProductionEnvironment, TRUST_PROXY: '0' }),
    ).rejects.toThrow('TRUST_PROXY');
  });

  it('requires an HTTPS password reset URL in production', async () => {
    await expect(
      importEnvironment({
        ...validProductionEnvironment,
        PASSWORD_RESET_URL_BASE: 'http://localhost:5173/reset-password',
      }),
    ).rejects.toThrow('PASSWORD_RESET_URL_BASE');
  });

  it('requires a distinct OTP hash secret in production', async () => {
    await expect(
      importEnvironment({
        ...validProductionEnvironment,
        OTP_HASH_SECRET: productionJwtSecret,
      }),
    ).rejects.toThrow('OTP_HASH_SECRET');
  });

  it('requires an HTTPS Brevo API URL in production', async () => {
    await expect(
      importEnvironment({
        ...validProductionEnvironment,
        BREVO_API_URL: 'http://api.brevo.com/v3/smtp/email',
      }),
    ).rejects.toThrow('BREVO_API_URL');
  });

  it('refuses live Razorpay mode in production', async () => {
    await expect(
      importEnvironment({ ...validProductionEnvironment, RAZORPAY_MODE: 'live' }),
    ).rejects.toThrow('RAZORPAY_MODE');
  });
});
