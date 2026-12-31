import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import { OtpRecordModel, type OtpPurpose } from '../models/otpRecord.model.js';
import type { RequestMeta } from '../utils/request.js';

export interface IssueOtpInput {
  identifier: string;
  purpose: OtpPurpose;
  meta?: RequestMeta;
}

export interface IssuedOtp {
  code: string;
  expiresAt: Date;
}

/** Cryptographically secure numeric code with leading zeroes preserved. */
export function generateOtp(length = env.OTP_LENGTH): string {
  const max = 10 ** length;
  return randomInt(0, max).toString().padStart(length, '0');
}

export function hashOtp(code: string): string {
  return createHmac('sha256', env.OTP_HASH_SECRET).update(code).digest('hex');
}

function codesMatch(storedHash: string, candidateHash: string): boolean {
  const stored = Buffer.from(storedHash, 'hex');
  const candidate = Buffer.from(candidateHash, 'hex');

  return stored.length === candidate.length && timingSafeEqual(stored, candidate);
}

/**
 * Creates a new OTP after enforcing a resend cooldown, invalidating any previous active code.
 * Throws `OTP_RESEND_TOO_SOON` when called inside the cooldown window.
 */
export async function issueOtp(input: IssueOtpInput): Promise<IssuedOtp> {
  const identifier = input.identifier.trim().toLowerCase();
  const now = new Date();
  const cooldownStart = new Date(now.getTime() - env.OTP_RESEND_COOLDOWN_SECONDS * 1_000);

  const recent = await OtpRecordModel.findOne({
    identifier,
    purpose: input.purpose,
    consumedAt: null,
    lastSentAt: { $gte: cooldownStart },
  });

  if (recent) {
    throw new HttpError(
      429,
      'Please wait before requesting another verification code.',
      'OTP_RESEND_TOO_SOON',
    );
  }

  await OtpRecordModel.updateMany(
    { identifier, purpose: input.purpose, consumedAt: null },
    { $set: { consumedAt: now } },
  );

  const code = generateOtp();
  const expiresAt = new Date(now.getTime() + env.OTP_EXPIRY_MINUTES * 60_000);

  await OtpRecordModel.create({
    identifier,
    identifierType: 'email',
    purpose: input.purpose,
    codeHash: hashOtp(code),
    attempts: 0,
    maxAttempts: env.OTP_MAX_ATTEMPTS,
    expiresAt,
    lastSentAt: now,
    requestIpHash: input.meta?.ipHash,
    userAgent: input.meta?.userAgent,
  });

  return { code, expiresAt };
}

/**
 * Verifies and atomically consumes an OTP. Attempts are counted even when the code is wrong,
 * and an exhausted code can never be redeemed again.
 */
export async function verifyOtp(
  identifierInput: string,
  purpose: OtpPurpose,
  code: string,
): Promise<void> {
  const identifier = identifierInput.trim().toLowerCase();
  const record = await OtpRecordModel.findOne({
    identifier,
    purpose,
    consumedAt: null,
  })
    .sort({ createdAt: -1 })
    .select('+codeHash');

  if (!record) {
    throw new HttpError(400, 'The verification code is invalid or has expired.', 'OTP_INVALID');
  }

  if (record.attempts >= record.maxAttempts) {
    throw new HttpError(
      429,
      'Too many incorrect verification attempts. Request a new code.',
      'OTP_MAX_ATTEMPTS_EXCEEDED',
    );
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(400, 'The verification code has expired.', 'OTP_EXPIRED');
  }

  const matches = codesMatch(record.codeHash, hashOtp(code));

  await OtpRecordModel.updateOne({ _id: record._id }, { $inc: { attempts: 1 } });

  if (!matches) {
    throw new HttpError(400, 'The verification code is invalid.', 'OTP_INVALID');
  }

  const consumed = await OtpRecordModel.findOneAndUpdate(
    { _id: record._id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
  );

  if (!consumed) {
    throw new HttpError(400, 'The verification code has already been used.', 'OTP_INVALID');
  }
}
