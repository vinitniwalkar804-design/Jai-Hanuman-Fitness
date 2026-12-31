import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { env } from '../config/env.js';

interface RateLimitEntry {
  count: number;
  resetAt: number;
  lastSeenAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  resetAt: number;
  retryAfterMs: number;
}

/**
 * A bounded in-memory counter store.
 *
 * Each limiter owns one store. Keys are hashed callers, never raw emails or IP addresses. When the
 * map reaches its configured cap, expired entries are removed first; if it is still full, the
 * least-recently-seen key is evicted so attacker-controlled identifiers cannot grow memory without
 * bound.
 */
export class BoundedRateLimitStore {
  private readonly entries = new Map<string, RateLimitEntry>();
  private readonly maxKeys: number;

  constructor(maxKeys: number) {
    this.maxKeys = maxKeys;
  }

  get size(): number {
    return this.entries.size;
  }

  consume(key: string, windowMs: number, limit: number, now = Date.now()): RateLimitResult {
    let entry = this.entries.get(key);

    if (entry && entry.resetAt <= now) {
      this.entries.delete(key);
      entry = undefined;
    }

    if (!entry && this.entries.size >= this.maxKeys) {
      this.evictOne(now);
    }

    if (!entry) {
      entry = { count: 0, resetAt: now + windowMs, lastSeenAt: now };
      this.entries.set(key, entry);
    }

    entry.count += 1;
    entry.lastSeenAt = now;

    return {
      allowed: entry.count <= limit,
      count: entry.count,
      limit,
      resetAt: entry.resetAt,
      retryAfterMs: Math.max(0, entry.resetAt - now),
    };
  }

  private evictOne(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) {
        this.entries.delete(key);
      }
    }

    if (this.entries.size < this.maxKeys) {
      return;
    }

    let oldestKey: string | undefined;
    let oldestSeenAt = Number.POSITIVE_INFINITY;

    for (const [key, entry] of this.entries) {
      if (entry.lastSeenAt < oldestSeenAt) {
        oldestKey = key;
        oldestSeenAt = entry.lastSeenAt;
      }
    }

    if (oldestKey !== undefined) {
      this.entries.delete(oldestKey);
    }
  }
}

export interface AuthRateLimiterOptions {
  windowMs?: number;
  limit?: number;
  maxKeys?: number;
  keyGenerator?: (req: Request) => string;
  message?: string;
}

function hashKey(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function clientIpKey(req: Request): string {
  return `ip:${hashKey(req.ip ?? 'unknown')}`;
}

function emailKey(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  const email = body && typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  return email.length > 0 ? `email:${hashKey(email)}` : clientIpKey(req);
}

/**
 * Rate limiter for credential and email endpoints.
 *
 * The window and threshold are configurable so deployments can tune them; tests use high
 * thresholds and assert the limiter separately.
 */
export function createAuthRateLimiter(options: AuthRateLimiterOptions = {}): RequestHandler {
  const windowMs = options.windowMs ?? env.RATE_LIMIT_AUTH_WINDOW_MINUTES * 60_000;
  const limit = options.limit ?? env.RATE_LIMIT_AUTH_MAX;
  const store = new BoundedRateLimitStore(options.maxKeys ?? env.RATE_LIMIT_MAX_KEYS);
  const keyGenerator = options.keyGenerator ?? clientIpKey;
  const message = options.message ?? 'Too many authentication requests. Try again later.';

  return (req, res, next) => {
    const result = store.consume(keyGenerator(req), windowMs, limit);

    res.setHeader('RateLimit-Limit', String(result.limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, result.limit - result.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(result.resetAt / 1_000)));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.retryAfterMs / 1_000))));
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message,
        },
      });
      return;
    }

    next();
  };
}

const authWindowMs = env.RATE_LIMIT_AUTH_WINDOW_MINUTES * 60_000;

/** Backwards-compatible generic limiter retained for non-route-specific use and tests. */
export const authRateLimiter = createAuthRateLimiter();

export const authRateLimiters = {
  loginIp: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_LOGIN_MAX,
  }),
  loginIdentity: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_LOGIN_IDENTITY_MAX,
    keyGenerator: emailKey,
  }),
  registerIp: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_REGISTER_MAX,
  }),
  registerIdentity: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_REGISTER_IDENTITY_MAX,
    keyGenerator: emailKey,
  }),
  refreshIp: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_REFRESH_MAX,
  }),
  emailIp: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_EMAIL_MAX,
  }),
  emailIdentity: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_EMAIL_IDENTITY_MAX,
    keyGenerator: emailKey,
  }),
  passwordResetIp: createAuthRateLimiter({
    windowMs: authWindowMs,
    limit: env.RATE_LIMIT_PASSWORD_RESET_MAX,
  }),
} as const;

/**
 * Rate limiter for the provider webhook endpoint.
 *
 * Webhooks are unauthenticated by design (authenticity comes from the HMAC signature), so the
 * limiter is the first line of defence against floods of forged or replayed deliveries. It is keyed
 * by caller IP and bounded in memory like every other limiter.
 */
export const webhookRateLimiter = createAuthRateLimiter({
  windowMs: env.RATE_LIMIT_WEBHOOK_WINDOW_MINUTES * 60_000,
  limit: env.RATE_LIMIT_WEBHOOK_MAX,
  message: 'Too many webhook requests. Try again later.',
});

/** Keys by the authenticated principal when present, falling back to the caller IP. */
function authenticatedUserKey(req: Request): string {
  const userId = req.auth?.userId;
  return userId ? `user:${hashKey(userId)}` : clientIpKey(req);
}

/**
 * Rate limiter for attendance check-in / scan endpoints. Keyed per authenticated user (or IP for
 * unauthenticated probes) so one member cannot spam redemption attempts and brute-force tokens.
 */
export const checkinRateLimiter = createAuthRateLimiter({
  windowMs: env.RATE_LIMIT_CHECKIN_WINDOW_MINUTES * 60_000,
  limit: env.RATE_LIMIT_CHECKIN_MAX,
  keyGenerator: authenticatedUserKey,
  message: 'Too many check-in attempts. Please wait and try again.',
});

/** Rate limiter for QR issue/rotate/revoke endpoints. */
export const qrRateLimiter = createAuthRateLimiter({
  windowMs: env.RATE_LIMIT_QR_WINDOW_MINUTES * 60_000,
  limit: env.RATE_LIMIT_QR_MAX,
  keyGenerator: authenticatedUserKey,
  message: 'Too many QR requests. Please wait and try again.',
});

const chatWindowMs = env.RATE_LIMIT_CHAT_WINDOW_MINUTES * 60_000;
const chatMessageStore = new BoundedRateLimitStore(env.RATE_LIMIT_MAX_KEYS);
const chatTypingStore = new BoundedRateLimitStore(env.RATE_LIMIT_MAX_KEYS);
const chatEventStore = new BoundedRateLimitStore(env.RATE_LIMIT_MAX_KEYS);

export const chatMessageRateLimiter = createAuthRateLimiter({
  windowMs: chatWindowMs,
  limit: env.RATE_LIMIT_CHAT_MESSAGE_MAX,
  keyGenerator: authenticatedUserKey,
  message: 'Too many messages. Please wait and try again.',
});

export function consumeChatMessageLimit(userId: string): boolean {
  return chatMessageStore.consume(
    `chat:message:${hashKey(userId)}`,
    chatWindowMs,
    env.RATE_LIMIT_CHAT_MESSAGE_MAX,
  ).allowed;
}

export function consumeChatTypingLimit(userId: string): boolean {
  return chatTypingStore.consume(
    `chat:typing:${hashKey(userId)}`,
    chatWindowMs,
    env.RATE_LIMIT_CHAT_TYPING_MAX,
  ).allowed;
}

/** Limits room membership and read-receipt operations, which are also write-capable. */
export function consumeChatEventLimit(userId: string, action: 'join' | 'read'): boolean {
  return chatEventStore.consume(
    `chat:${action}:${hashKey(userId)}`,
    chatWindowMs,
    env.RATE_LIMIT_CHAT_EVENT_MAX,
  ).allowed;
}
