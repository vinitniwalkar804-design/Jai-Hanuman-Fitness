import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  PasswordResetTokenModel,
  RefreshTokenModel,
  UserModel,
  type UserDocument,
  type UserRole,
} from '../models/index.js';
import { recordAuditEvent } from './audit.service.js';
import { getMailService, type MailMessage } from './mail/index.js';
import { issueOtp, verifyOtp } from './otp.service.js';
import {
  hashPassword,
  isStrongPassword,
  runDummyPasswordCheck,
  verifyPassword,
} from '../utils/password.js';
import type { RequestMeta } from '../utils/request.js';
import {
  createOpaqueToken,
  getAccessTokenTtlSeconds,
  getRefreshTokenTtlMs,
  hashOpaqueToken,
  signAccessToken,
} from '../utils/tokens.js';

export interface RegisterInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: UserDocument;
}

export interface RegistrationResult {
  user: UserDocument;
  emailVerificationSent: boolean;
  devCode?: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isDuplicateKey(
  error: unknown,
): error is { code: number; keyPattern?: Record<string, unknown> } {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000
  );
}

function duplicateIdentityError(error: { keyPattern?: Record<string, unknown> }): HttpError {
  if (error.keyPattern?.phone) {
    return new HttpError(409, 'That phone number is already registered.', 'PHONE_IN_USE');
  }

  return new HttpError(409, 'An account with that email already exists.', 'EMAIL_IN_USE');
}

async function sendMail(message: MailMessage): Promise<boolean> {
  try {
    const receipt = await getMailService().send(message);
    return receipt.accepted;
  } catch (error) {
    console.error('[mail] delivery failed', error instanceof Error ? error.name : 'UnknownError');
    return false;
  }
}

async function sendVerificationCode(
  email: string,
  code: string,
  meta: RequestMeta,
): Promise<boolean> {
  const sent = await sendMail({
    to: email,
    subject: 'Verify your Jai Hanuman Fitness email',
    text: `Your Jai Hanuman Fitness verification code is ${code}. It expires in ${env.OTP_EXPIRY_MINUTES} minutes. If you did not create an account, ignore this email.`,
    html: `<p>Your Jai Hanuman Fitness verification code is <strong>${code}</strong>.</p><p>It expires in ${env.OTP_EXPIRY_MINUTES} minutes. If you did not create an account, ignore this email.</p>`,
  });

  if (!sent) {
    console.error('[auth] verification email was not accepted by the mail provider', {
      emailDomain: email.split('@')[1] ?? 'unknown',
      ipHash: meta.ipHash,
    });
  }

  return sent;
}

async function createSession(
  user: UserDocument,
  meta: RequestMeta,
  family = createOpaqueToken(24),
): Promise<LoginResult> {
  const refreshToken = createOpaqueToken();
  const refreshExpiresAt = new Date(Date.now() + getRefreshTokenTtlMs());

  await RefreshTokenModel.create({
    user: user._id,
    tokenHash: hashOpaqueToken(refreshToken),
    family,
    expiresAt: refreshExpiresAt,
    userAgent: meta.userAgent,
    ipHash: meta.ipHash,
  });

  return {
    accessToken: signAccessToken(user._id.toString(), user.role),
    refreshToken,
    refreshExpiresAt,
    user,
  };
}

async function revokeFamily(family: string, reason: string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { family, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

async function revokeAllForUser(userId: string, reason: string): Promise<void> {
  await RefreshTokenModel.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

async function recordFailedLogin(user: UserDocument): Promise<void> {
  const attempts = user.failedLoginAttempts + 1;
  const update: Record<string, unknown> = { failedLoginAttempts: attempts };

  if (attempts >= env.MAX_LOGIN_ATTEMPTS) {
    update.lockedUntil = new Date(Date.now() + env.LOCKOUT_MINUTES * 60_000);
  }

  await UserModel.updateOne({ _id: user._id }, { $set: update });
}

export async function register(
  input: RegisterInput,
  meta: RequestMeta,
): Promise<RegistrationResult> {
  if (!isStrongPassword(input.password)) {
    throw new HttpError(
      400,
      'Password must be 8-72 characters and include at least one letter and one number.',
      'WEAK_PASSWORD',
    );
  }

  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);

  let user: UserDocument;

  try {
    user = await UserModel.create({
      fullName: input.fullName.trim(),
      email,
      ...(input.phone ? { phone: input.phone } : {}),
      passwordHash,
      role: 'member',
      isActive: true,
      isEmailVerified: false,
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw duplicateIdentityError(error);
    }
    throw error;
  }

  let emailVerificationSent = false;
  let devCode: string | undefined;

  try {
    const issued = await issueOtp({ identifier: email, purpose: 'verify_email', meta });
    emailVerificationSent = await sendVerificationCode(email, issued.code, meta);

    if (env.OTP_DEV_ECHO && env.NODE_ENV !== 'production') {
      devCode = issued.code;
    }
  } catch (error) {
    if (!(error instanceof HttpError && error.code === 'OTP_RESEND_TOO_SOON')) {
      throw error;
    }
  }

  await recordAuditEvent({
    action: 'auth.register',
    outcome: 'success',
    actorId: user._id.toString(),
    actorRole: user.role,
    meta,
    metadata: { emailVerificationSent },
  });

  return {
    user,
    emailVerificationSent,
    ...(devCode ? { devCode } : {}),
  };
}

export async function login(
  emailInput: string,
  password: string,
  meta: RequestMeta,
): Promise<LoginResult> {
  const email = normalizeEmail(emailInput);
  const user = await UserModel.findOne({ email }).select('+passwordHash');

  if (!user || !user.passwordHash) {
    await runDummyPasswordCheck(password);
    await recordAuditEvent({
      action: 'auth.login_failed',
      outcome: 'failure',
      severity: 'warning',
      meta,
      metadata: { reason: 'invalid_credentials' },
    });
    throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await recordAuditEvent({
      action: 'auth.account_locked',
      outcome: 'failure',
      severity: 'warning',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
      metadata: { reason: 'locked' },
    });
    throw new HttpError(429, 'Too many failed login attempts. Try again later.', 'ACCOUNT_LOCKED');
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);

  if (!passwordMatches) {
    await recordFailedLogin(user);
    await recordAuditEvent({
      action: 'auth.login_failed',
      outcome: 'failure',
      severity: 'warning',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
      metadata: { reason: 'invalid_credentials' },
    });
    throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    await recordAuditEvent({
      action: 'auth.login_failed',
      outcome: 'failure',
      severity: 'warning',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
      metadata: { reason: 'account_disabled' },
    });
    throw new HttpError(403, 'This account is disabled.', 'ACCOUNT_DISABLED');
  }

  if (!user.isEmailVerified) {
    await recordAuditEvent({
      action: 'auth.login_failed',
      outcome: 'failure',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
      metadata: { reason: 'email_not_verified' },
    });
    throw new HttpError(403, 'Verify your email address before signing in.', 'EMAIL_NOT_VERIFIED');
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await UserModel.updateOne(
    { _id: user._id },
    {
      $set: { failedLoginAttempts: 0, lastLoginAt: user.lastLoginAt },
      $unset: { lockedUntil: 1 },
    },
  );

  await recordAuditEvent({
    action: 'auth.login_succeeded',
    outcome: 'success',
    actorId: user._id.toString(),
    actorRole: user.role,
    meta,
  });

  return createSession(user, meta);
}

export async function refreshSession(
  rawRefreshToken: string | undefined,
  meta: RequestMeta,
): Promise<LoginResult> {
  if (!rawRefreshToken) {
    throw new HttpError(401, 'A refresh token is required.', 'REFRESH_TOKEN_MISSING');
  }

  const tokenHash = hashOpaqueToken(rawRefreshToken);
  const stored = await RefreshTokenModel.findOne({ tokenHash });

  if (!stored) {
    throw new HttpError(401, 'The refresh token is invalid.', 'INVALID_REFRESH_TOKEN');
  }

  if (stored.revokedAt) {
    await revokeFamily(stored.family, 'reuse_detected');
    await recordAuditEvent({
      action: 'auth.refresh_reuse_detected',
      outcome: 'failure',
      severity: 'critical',
      actorId: stored.user.toString(),
      meta,
      metadata: { reason: 'revoked_token_reused' },
    });
    throw new HttpError(
      401,
      'This session is no longer valid. Sign in again.',
      'REFRESH_TOKEN_REUSED',
    );
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    await RefreshTokenModel.updateOne(
      { _id: stored._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'expired' } },
    );
    throw new HttpError(401, 'The refresh token has expired.', 'REFRESH_TOKEN_EXPIRED');
  }

  const user = await UserModel.findById(stored.user);

  if (!user) {
    await revokeFamily(stored.family, 'reuse_detected');
    throw new HttpError(401, 'The refresh token is invalid.', 'INVALID_REFRESH_TOKEN');
  }

  if (!user.isActive) {
    await revokeFamily(stored.family, 'account_disabled');
    await recordAuditEvent({
      action: 'auth.refresh_failed',
      outcome: 'failure',
      severity: 'warning',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
      metadata: { reason: 'account_disabled' },
    });
    throw new HttpError(403, 'This account is disabled.', 'ACCOUNT_DISABLED');
  }

  const now = new Date();
  const rotated = await RefreshTokenModel.findOneAndUpdate(
    { _id: stored._id, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: 'rotated' } },
    { returnDocument: 'after' },
  );

  if (!rotated) {
    await revokeFamily(stored.family, 'reuse_detected');
    await recordAuditEvent({
      action: 'auth.refresh_reuse_detected',
      outcome: 'failure',
      severity: 'critical',
      actorId: stored.user.toString(),
      meta,
      metadata: { reason: 'concurrent_token_reuse' },
    });
    throw new HttpError(
      401,
      'This session is no longer valid. Sign in again.',
      'REFRESH_TOKEN_REUSED',
    );
  }

  const session = await createSession(user, meta, stored.family);
  const replacement = await RefreshTokenModel.findOne({
    tokenHash: hashOpaqueToken(session.refreshToken),
  }).select('_id');

  if (replacement) {
    await RefreshTokenModel.updateOne(
      { _id: rotated._id },
      { $set: { replacedBy: replacement._id } },
    );
  }

  return session;
}

export async function logout(
  rawRefreshToken: string | undefined,
  meta?: RequestMeta,
): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }

  const tokenHash = hashOpaqueToken(rawRefreshToken);
  const stored = await RefreshTokenModel.findOne({ tokenHash, revokedAt: null }).select('user');

  await RefreshTokenModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
  );

  if (stored) {
    await recordAuditEvent({
      action: 'auth.logout',
      outcome: 'success',
      actorId: stored.user.toString(),
      ...(meta ? { meta } : {}),
    });
  }
}

export async function logoutAll(
  userId: string,
  meta?: RequestMeta,
  actorRole?: UserRole,
): Promise<void> {
  await revokeAllForUser(userId, 'logout_all');
  await recordAuditEvent({
    action: 'auth.logout_all',
    outcome: 'success',
    actorId: userId,
    ...(actorRole ? { actorRole } : {}),
    ...(meta ? { meta } : {}),
  });
}

export async function verifyEmail(
  emailInput: string,
  code: string,
  meta?: RequestMeta,
): Promise<UserDocument> {
  const email = normalizeEmail(emailInput);
  await verifyOtp(email, 'verify_email', code);

  const user = await UserModel.findOne({ email });

  if (!user) {
    throw new HttpError(400, 'The verification code is invalid.', 'OTP_INVALID');
  }

  user.isEmailVerified = true;
  user.emailVerifiedAt = new Date();
  await UserModel.updateOne(
    { _id: user._id },
    { $set: { isEmailVerified: true, emailVerifiedAt: user.emailVerifiedAt } },
  );

  await recordAuditEvent({
    action: 'auth.email_verified',
    outcome: 'success',
    actorId: user._id.toString(),
    actorRole: user.role,
    ...(meta ? { meta } : {}),
  });

  return user;
}

export async function resendVerification(
  emailInput: string,
  meta: RequestMeta,
): Promise<{ sent: boolean }> {
  const email = normalizeEmail(emailInput);
  const user = await UserModel.findOne({ email });

  if (!user || !user.isActive || user.isEmailVerified) {
    return { sent: false };
  }

  try {
    const issued = await issueOtp({ identifier: email, purpose: 'verify_email', meta });
    const sent = await sendVerificationCode(email, issued.code, meta);

    if (sent) {
      await recordAuditEvent({
        action: 'auth.verification_resent',
        outcome: 'success',
        actorId: user._id.toString(),
        actorRole: user.role,
        meta,
      });
    }

    return { sent };
  } catch (error) {
    if (error instanceof HttpError && error.code === 'OTP_RESEND_TOO_SOON') {
      return { sent: false };
    }
    throw error;
  }
}

export async function requestPasswordReset(
  emailInput: string,
  meta: RequestMeta,
): Promise<{ sent: boolean }> {
  const email = normalizeEmail(emailInput);
  const user = await UserModel.findOne({ email });

  if (!user || !user.isActive) {
    return { sent: false };
  }

  const cooldownStart = new Date(Date.now() - env.OTP_RESEND_COOLDOWN_SECONDS * 1_000);
  const recent = await PasswordResetTokenModel.findOne({
    user: user._id,
    usedAt: null,
    createdAt: { $gte: cooldownStart },
  });

  if (recent) {
    return { sent: false };
  }

  await PasswordResetTokenModel.updateMany(
    { user: user._id, usedAt: null },
    { $set: { usedAt: new Date() } },
  );

  const rawToken = createOpaqueToken(32);
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TOKEN_TTL_MINUTES * 60_000);

  await PasswordResetTokenModel.create({
    user: user._id,
    tokenHash: hashOpaqueToken(rawToken),
    expiresAt,
    requestIpHash: meta.ipHash,
    userAgent: meta.userAgent,
  });

  const resetUrl = `${env.PASSWORD_RESET_URL_BASE}?token=${encodeURIComponent(rawToken)}`;

  const sent = await sendMail({
    to: email,
    subject: 'Reset your Jai Hanuman Fitness password',
    text: `Use this link to reset your password: ${resetUrl}\n\nThis link expires in ${env.PASSWORD_RESET_TOKEN_TTL_MINUTES} minutes and can only be used once. If you did not request a reset, ignore this email.`,
    html: `<p>Use the link below to reset your password. It expires in ${env.PASSWORD_RESET_TOKEN_TTL_MINUTES} minutes and can only be used once.</p><p><a href="${resetUrl}">Reset password</a></p><p>If you did not request a reset, ignore this email.</p>`,
  });

  if (sent) {
    await recordAuditEvent({
      action: 'auth.password_reset_requested',
      outcome: 'success',
      actorId: user._id.toString(),
      actorRole: user.role,
      meta,
    });
  }

  return { sent };
}

export async function resetPassword(
  rawToken: string,
  newPassword: string,
  meta?: RequestMeta,
): Promise<void> {
  if (!isStrongPassword(newPassword)) {
    throw new HttpError(
      400,
      'Password must be 8-72 characters and include at least one letter and one number.',
      'WEAK_PASSWORD',
    );
  }

  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();
  const stored = await PasswordResetTokenModel.findOne({
    tokenHash,
    usedAt: null,
    expiresAt: { $gt: now },
  });

  if (!stored) {
    throw new HttpError(
      400,
      'The password reset link is invalid or has expired.',
      'INVALID_RESET_TOKEN',
    );
  }

  const consumed = await PasswordResetTokenModel.findOneAndUpdate(
    { _id: stored._id, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: 'after' },
  );

  if (!consumed) {
    throw new HttpError(
      400,
      'The password reset link is invalid or has expired.',
      'INVALID_RESET_TOKEN',
    );
  }

  const passwordHash = await hashPassword(newPassword);
  const updated = await UserModel.updateOne(
    { _id: stored.user },
    {
      $set: { passwordHash, passwordChangedAt: now, failedLoginAttempts: 0 },
      $unset: { lockedUntil: 1 },
    },
  );

  if (updated.matchedCount === 0) {
    throw new HttpError(
      400,
      'The password reset link is invalid or has expired.',
      'INVALID_RESET_TOKEN',
    );
  }

  await revokeAllForUser(stored.user.toString(), 'password_reset');
  await recordAuditEvent({
    action: 'auth.password_reset_completed',
    outcome: 'success',
    actorId: stored.user.toString(),
    ...(meta ? { meta } : {}),
  });
}

export async function updateOwnProfile(
  user: UserDocument,
  updates: { fullName?: string; phone?: string | null },
): Promise<UserDocument> {
  const changes: Record<string, unknown> = {};
  const update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> } = {};

  if (updates.fullName !== undefined) {
    changes.fullName = updates.fullName.trim();
  }
  if (updates.phone !== undefined && updates.phone !== null) {
    changes.phone = updates.phone.trim();
  }
  if (Object.keys(changes).length > 0) {
    update.$set = changes;
  }
  if (updates.phone === null) {
    update.$unset = { phone: 1 };
  }

  try {
    const updated = await UserModel.findByIdAndUpdate(user._id, update, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new HttpError(404, 'User not found.', 'USER_NOT_FOUND');
    }

    return updated;
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new HttpError(409, 'That phone number is already registered.', 'PHONE_IN_USE');
    }
    throw error;
  }
}

export { getAccessTokenTtlSeconds };
