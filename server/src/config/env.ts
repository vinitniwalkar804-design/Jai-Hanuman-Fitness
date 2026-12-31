import { randomBytes } from 'node:crypto';
import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment validation.
 *
 * Production requires strong, explicitly configured secrets. Development and test may start
 * without them: an ephemeral process-local secret is generated so the API is usable locally
 * without ever shipping a hardcoded fallback. Ephemeral secrets invalidate tokens on restart,
 * which is acceptable locally and never happens in production.
 *
 * MONGODB_URI is required in production. It stays optional in development and test so the
 * server can start (with readiness reporting the database as unavailable) and so automated
 * tests never need real Atlas credentials.
 */
const mongoUriSchema = z
  .string()
  .trim()
  .refine(
    (value) => value.length === 0 || /^mongodb(\+srv)?:\/\//i.test(value),
    'must start with mongodb:// or mongodb+srv://',
  );

const emptyStringToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim().length === 0 ? undefined : value;

const booleanFromString = (value: unknown): unknown => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    if (value.trim().toLowerCase() === 'true') {
      return true;
    }
    if (value.trim().toLowerCase() === 'false') {
      return false;
    }
  }
  return value;
};

const durationPattern = /^\d+[smhd]$/;
const PLACEHOLDER_SECRET_PATTERN =
  /^(change[-_]?me|secret|test|password|replace[-_]?me|your[-_].*)$/i;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);

function isPublicHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !LOCAL_HOSTNAMES.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isProductionCorsOrigin(value: string): boolean {
  const trimmed = value.trim();

  if (trimmed.length === 0 || trimmed.includes('*')) {
    return false;
  }

  try {
    const url = new URL(trimmed);
    return (
      url.protocol === 'https:' &&
      !LOCAL_HOSTNAMES.has(url.hostname.toLowerCase()) &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    APP_NAME: z.string().min(1).default('Jai Hanuman Fitness API'),
    APP_VERSION: z.string().min(1).default('0.1.0'),
    CORS_ORIGINS: z.string().min(1).default('http://localhost:5173,http://localhost:5174'),
    SOCKET_PATH: z.string().trim().min(1).default('/socket.io'),
    TRUST_PROXY: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(0).max(10).default(0),
    ),
    MONGODB_URI: mongoUriSchema.default(''),
    MONGODB_DB_NAME: z.string().trim().max(64).default(''),
    MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(100).max(60_000).default(10_000),
    ),

    JWT_SECRET: z.string().trim().default(''),
    JWT_REFRESH_SECRET: z.string().trim().default(''),
    JWT_EXPIRES_IN: z
      .string()
      .trim()
      .regex(durationPattern, 'must look like 15m, 12h or 7d')
      .default('15m'),
    JWT_REFRESH_EXPIRES_IN: z
      .string()
      .trim()
      .regex(durationPattern, 'must look like 15m, 12h or 7d')
      .default('7d'),
    JWT_ISSUER: z.string().trim().min(1).default('jai-hanuman-fitness'),
    JWT_AUDIENCE: z.string().trim().min(1).default('jai-hanuman-fitness-app'),
    BCRYPT_SALT_ROUNDS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(4).max(15).default(12),
    ),
    MAX_LOGIN_ATTEMPTS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(20).default(5),
    ),
    LOCKOUT_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(15),
    ),

    REFRESH_COOKIE_NAME: z.string().trim().min(1).max(64).default('jhf_refresh_token'),
    REFRESH_COOKIE_PATH: z.string().trim().min(1).default('/api/v1/auth'),
    COOKIE_SECURE: z.preprocess(booleanFromString, z.boolean().default(false)),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().trim().default(''),

    OTP_LENGTH: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(6).max(8).default(6),
    ),
    OTP_EXPIRY_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(60).default(10),
    ),
    OTP_MAX_ATTEMPTS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(20).default(5),
    ),
    OTP_RESEND_COOLDOWN_SECONDS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(10).max(3_600).default(60),
    ),
    OTP_HASH_SECRET: z.string().trim().default(''),
    OTP_DEV_ECHO: z.preprocess(booleanFromString, z.boolean().default(false)),
    PASSWORD_RESET_TOKEN_TTL_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(5).max(1_440).default(30),
    ),
    PASSWORD_RESET_URL_BASE: z
      .string()
      .trim()
      .min(1)
      .default('http://localhost:5173/reset-password'),

    MAIL_MODE: z.enum(['mock', 'brevo']).default('mock'),
    BREVO_API_KEY: z.string().trim().default(''),
    BREVO_API_URL: z.string().trim().url().default('https://api.brevo.com/v3/smtp/email'),
    MAIL_FROM_NAME: z.string().trim().min(1).default('Jai Hanuman Fitness'),
    MAIL_FROM_EMAIL: z.string().trim().email().default('noreply@example.com'),

    RATE_LIMIT_AUTH_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(10),
    ),
    RATE_LIMIT_AUTH_WINDOW_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(15),
    ),
    RATE_LIMIT_LOGIN_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(10),
    ),
    RATE_LIMIT_LOGIN_IDENTITY_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(5),
    ),
    RATE_LIMIT_REGISTER_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(5),
    ),
    RATE_LIMIT_REGISTER_IDENTITY_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(3),
    ),
    RATE_LIMIT_REFRESH_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(30),
    ),
    RATE_LIMIT_EMAIL_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(10),
    ),
    RATE_LIMIT_EMAIL_IDENTITY_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(5),
    ),
    RATE_LIMIT_PASSWORD_RESET_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(10),
    ),
    RATE_LIMIT_MAX_KEYS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(100).max(1_000_000).default(10_000),
    ),

    RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
    RAZORPAY_KEY_ID: z.string().trim().default(''),
    RAZORPAY_KEY_SECRET: z.string().trim().default(''),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().default(''),
    WEBHOOK_MAX_BODY_BYTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1_024).max(10_000_000).default(1_000_000),
    ),
    WEBHOOK_INVALID_AUDIT_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(0).max(1_000).default(10),
    ),
    RATE_LIMIT_WEBHOOK_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(120),
    ),
    RATE_LIMIT_WEBHOOK_WINDOW_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(1),
    ),
    RECONCILIATION_BATCH_LIMIT: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_000).default(100),
    ),

    QR_TOKEN_TTL_SECONDS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(15).max(3_600).default(60),
    ),
    ATTENDANCE_GRACE_HOURS: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(0).max(72).default(2),
    ),
    MAX_CHECKINS_PER_DAY: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(10).default(1),
    ),
    ALLOW_SELF_CHECKIN: z.preprocess(booleanFromString, z.boolean().default(true)),
    RATE_LIMIT_CHECKIN_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(30),
    ),
    RATE_LIMIT_CHECKIN_WINDOW_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(1),
    ),
    RATE_LIMIT_QR_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(60),
    ),
    RATE_LIMIT_QR_WINDOW_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(1),
    ),
    RATE_LIMIT_CHAT_MESSAGE_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(30),
    ),
    RATE_LIMIT_CHAT_TYPING_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(60),
    ),
    RATE_LIMIT_CHAT_EVENT_MAX: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(100_000).default(120),
    ),
    RATE_LIMIT_CHAT_WINDOW_MINUTES: z.preprocess(
      emptyStringToUndefined,
      z.coerce.number().int().min(1).max(1_440).default(1),
    ),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV !== 'production') {
      return;
    }

    if (value.MONGODB_URI.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'is required in production',
      });
    }

    const corsOrigins = value.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0);
    if (corsOrigins.length === 0 || corsOrigins.some((origin) => !isProductionCorsOrigin(origin))) {
      context.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'must be a non-empty comma-separated list of exact HTTPS origins in production',
      });
    }

    if (value.TRUST_PROXY < 1) {
      context.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY'],
        message: 'must be at least 1 in production so rate limiting sees the real client IP',
      });
    }

    if (value.JWT_SECRET.length < 32 || PLACEHOLDER_SECRET_PATTERN.test(value.JWT_SECRET)) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'must be a random secret of at least 32 characters in production',
      });
    }

    if (
      value.JWT_REFRESH_SECRET.length < 32 ||
      PLACEHOLDER_SECRET_PATTERN.test(value.JWT_REFRESH_SECRET) ||
      value.JWT_REFRESH_SECRET === value.JWT_SECRET
    ) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'must be a distinct random secret of at least 32 characters in production',
      });
    }

    if (value.BCRYPT_SALT_ROUNDS < 10) {
      context.addIssue({
        code: 'custom',
        path: ['BCRYPT_SALT_ROUNDS'],
        message: 'must be at least 10 in production',
      });
    }

    if (value.OTP_DEV_ECHO) {
      context.addIssue({
        code: 'custom',
        path: ['OTP_DEV_ECHO'],
        message: 'must be false in production',
      });
    }

    if (
      value.OTP_HASH_SECRET.length < 32 ||
      PLACEHOLDER_SECRET_PATTERN.test(value.OTP_HASH_SECRET) ||
      value.OTP_HASH_SECRET === value.JWT_SECRET
    ) {
      context.addIssue({
        code: 'custom',
        path: ['OTP_HASH_SECRET'],
        message: 'must be a distinct random secret of at least 32 characters in production',
      });
    }

    if (!isPublicHttpsUrl(value.PASSWORD_RESET_URL_BASE)) {
      context.addIssue({
        code: 'custom',
        path: ['PASSWORD_RESET_URL_BASE'],
        message: 'must be an HTTPS URL on a non-local host in production',
      });
    }

    if (!value.COOKIE_SECURE) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'must be true in production',
      });
    }

    if (value.COOKIE_SAME_SITE === 'none' && !value.COOKIE_SECURE) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SAME_SITE'],
        message: 'requires COOKIE_SECURE=true',
      });
    }

    if (value.MAIL_MODE !== 'brevo') {
      context.addIssue({
        code: 'custom',
        path: ['MAIL_MODE'],
        message: 'must be brevo in production',
      });
    }

    if (value.MAIL_MODE === 'brevo' && value.BREVO_API_KEY.length < 10) {
      context.addIssue({
        code: 'custom',
        path: ['BREVO_API_KEY'],
        message: 'is required when MAIL_MODE=brevo',
      });
    }

    if (value.MAIL_MODE === 'brevo' && !isPublicHttpsUrl(value.BREVO_API_URL)) {
      context.addIssue({
        code: 'custom',
        path: ['BREVO_API_URL'],
        message: 'must be an HTTPS URL on a non-local host in production',
      });
    }

    if (value.MAIL_FROM_EMAIL.endsWith('@example.com')) {
      context.addIssue({
        code: 'custom',
        path: ['MAIL_FROM_EMAIL'],
        message: 'must be a real verified sender in production',
      });
    }

    if (value.RAZORPAY_MODE !== 'test') {
      context.addIssue({
        code: 'custom',
        path: ['RAZORPAY_MODE'],
        message: 'must be test in production until live payments are explicitly authorized',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

if (parsed.data.NODE_ENV !== 'production') {
  if (parsed.data.JWT_SECRET.length === 0) {
    parsed.data.JWT_SECRET = randomBytes(48).toString('hex');
  }
  if (parsed.data.JWT_REFRESH_SECRET.length === 0) {
    parsed.data.JWT_REFRESH_SECRET = randomBytes(48).toString('hex');
  }
}

if (parsed.data.OTP_HASH_SECRET.length === 0) {
  parsed.data.OTP_HASH_SECRET = parsed.data.JWT_SECRET;
}

export const env = parsed.data;

export const allowedOrigins = env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);
