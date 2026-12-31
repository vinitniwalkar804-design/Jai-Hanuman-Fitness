import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import { MemberModel, QrTokenModel, type QrTokenDocument } from '../models/index.js';
import type { UserRole } from '../models/user.model.js';
import { createOpaqueToken, hashOpaqueToken } from '../utils/tokens.js';
import type { RequestMeta } from '../utils/request.js';
import { assertMemberEligibleForAttendance } from './attendance.eligibility.js';
import { recordAuditEvent } from './audit.service.js';

export interface IssuedQrToken {
  token: string;
  expiresAt: Date;
  ttlSeconds: number;
  memberId: string;
  branchId: string;
}

async function getMemberForUser(userId: string) {
  return MemberModel.findOne({ user: userId });
}

/**
 * Issues a fresh single-use attendance QR token for the member's home branch.
 *
 * Any previously issued, unused token is revoked first so only the newest code is redeemable. The
 * raw token is returned once and never persisted — only its SHA-256 digest is stored.
 */
export async function issueQrToken(
  userId: string,
  actorRole: UserRole,
  meta: RequestMeta,
  sessionId?: string,
): Promise<IssuedQrToken> {
  const member = await getMemberForUser(userId);
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  await assertMemberEligibleForAttendance(member, member.branch.toString());

  const now = new Date();
  const ttlSeconds = env.QR_TOKEN_TTL_SECONDS;
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1_000);

  await QrTokenModel.updateMany(
    { member: member._id, usedAt: null, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: 'regenerated' } },
  );

  const token = createOpaqueToken(32);
  await QrTokenModel.create({
    member: member._id,
    branch: member.branch,
    tokenHash: hashOpaqueToken(token),
    purpose: 'attendance',
    expiresAt,
    ...(sessionId ? { sessionId } : {}),
    ...(meta.ipHash ? { ipHash: meta.ipHash } : {}),
  });

  await recordAuditEvent({
    action: 'attendance.qr_issued',
    outcome: 'success',
    actorId: userId,
    actorRole: actorRole,
    entityType: 'Member',
    entityId: member._id.toString(),
    meta,
    metadata: { branchId: member.branch.toString(), ttlSeconds },
  });

  return {
    token,
    expiresAt,
    ttlSeconds,
    memberId: member._id.toString(),
    branchId: member.branch.toString(),
  };
}

/** Explicit rotation — identical semantics to issuing a new token. */
export function rotateQrToken(
  userId: string,
  actorRole: UserRole,
  meta: RequestMeta,
  sessionId?: string,
): Promise<IssuedQrToken> {
  return issueQrToken(userId, actorRole, meta, sessionId);
}

/** Revokes every unused token for the member (e.g. member logs out or manually clears the code). */
export async function revokeQrTokens(
  userId: string,
  actorRole: UserRole,
  meta: RequestMeta,
): Promise<{ revoked: number }> {
  const member = await getMemberForUser(userId);
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  const now = new Date();
  const result = await QrTokenModel.updateMany(
    { member: member._id, usedAt: null, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: 'manual' } },
  );

  await recordAuditEvent({
    action: 'attendance.qr_revoked',
    outcome: 'success',
    actorId: userId,
    actorRole: actorRole,
    entityType: 'Member',
    entityId: member._id.toString(),
    meta,
    metadata: { revoked: result.modifiedCount },
  });

  return { revoked: result.modifiedCount };
}

/** Loads and validates a raw token without consuming it (used for authorization pre-checks). */
export async function findRedeemableToken(rawToken: string): Promise<QrTokenDocument> {
  const tokenHash = hashOpaqueToken(rawToken);
  const token = await QrTokenModel.findOne({ tokenHash, purpose: 'attendance' });

  if (!token) {
    throw new HttpError(400, 'This QR code is not valid.', 'QR_INVALID');
  }
  if (token.revokedAt) {
    throw new HttpError(410, 'This QR code has been revoked.', 'QR_REVOKED');
  }
  if (token.usedAt) {
    throw new HttpError(409, 'This QR code has already been used.', 'QR_ALREADY_USED');
  }
  if (token.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(410, 'This QR code has expired.', 'QR_EXPIRED');
  }

  return token;
}

/**
 * Atomically marks a token as used. The conditional update guarantees exactly one concurrent
 * redemption wins; every other attempt receives `QR_ALREADY_USED`.
 */
export async function releaseClaimedToken(tokenId: string): Promise<void> {
  await QrTokenModel.updateOne(
    { _id: tokenId, usedAt: { $ne: null }, attendance: null },
    { $unset: { usedAt: 1 } },
  );
}

export async function claimToken(tokenId: string): Promise<QrTokenDocument> {
  const now = new Date();
  const claimed = await QrTokenModel.findOneAndUpdate(
    { _id: tokenId, usedAt: null, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: 'after' },
  );

  if (!claimed) {
    throw new HttpError(409, 'This QR code has already been used.', 'QR_ALREADY_USED');
  }

  return claimed;
}
