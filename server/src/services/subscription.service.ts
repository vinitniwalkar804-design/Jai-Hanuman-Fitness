import mongoose from 'mongoose';
import {
  BranchModel,
  MemberModel,
  MembershipPlanModel,
  SubscriptionModel,
} from '../models/index.js';
import type { AuditAction } from '../models/auditLog.model.js';
import { addIstDays, endOfIstDay, istDateKey, startOfIstDay } from '../utils/date.util.js';
import { recordAuditEvent } from './audit.service.js';

function isObjectId(id: string) {
  return mongoose.Types.ObjectId.isValid(id);
}

async function getMemberForUser(userId: string) {
  if (!isObjectId(userId)) return null;
  return MemberModel.findOne({ user: userId }).lean();
}

function daysFromNow(days: number) {
  return startOfIstDay(addIstDays(istDateKey(), days));
}

function endOfDay(date: Date) {
  return endOfIstDay(istDateKey(date));
}

async function applyLazyExpiry() {
  const now = new Date();
  await SubscriptionModel.updateMany(
    { status: 'active', endDate: { $lt: now } },
    { $set: { status: 'expired', expiredAt: now } },
  );
}

async function audit(
  action: AuditAction,
  actorId: string | undefined,
  actorRole: string | undefined,
  entityId: string,
  metadata: Record<string, unknown> = {},
  requestId?: string,
  ipHash?: string,
  userAgent?: string,
) {
  try {
    const meta: Record<string, string> = {};
    if (requestId) meta.requestId = requestId;
    if (ipHash) meta.ipHash = ipHash;
    if (userAgent) meta.userAgent = userAgent;
    await recordAuditEvent({
      action,
      outcome: 'success',
      severity: 'info',
      actorId,
      actorRole: actorRole as 'admin' | 'member' | 'trainer' | undefined,
      entityType: 'subscription',
      entityId,
      meta,
      metadata: metadata as Record<string, string | number | boolean | null>,
    });
  } catch {
    // best effort
  }
}

export async function listMySubscriptions(userId: string) {
  await applyLazyExpiry();
  const member = await getMemberForUser(userId);
  if (!member) return [];
  return SubscriptionModel.find({ member: member._id }).sort({ createdAt: -1 }).lean();
}

export async function getMyCurrentSubscription(userId: string) {
  await applyLazyExpiry();
  const member = await getMemberForUser(userId);
  if (!member) return null;
  return SubscriptionModel.findOne({ member: member._id, status: 'active' })
    .sort({ activatedAt: -1, createdAt: -1 })
    .lean();
}

export async function createSubscriptionRequest(
  userId: string,
  actorRole: string | undefined,
  input: { planId: string; branchId: string; idempotencyKey?: string },
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  if (member.status !== 'active') throw new Error('MEMBER_NOT_ACTIVE');
  if (!isObjectId(input.planId) || !isObjectId(input.branchId)) throw new Error('INVALID_INPUT');

  if (input.idempotencyKey) {
    const existing = await SubscriptionModel.findOne({
      member: member._id,
      idempotencyKey: input.idempotencyKey,
    }).lean();
    if (existing) return existing;
  }

  const plan = await MembershipPlanModel.findById(input.planId).lean();
  if (!plan) throw new Error('PLAN_NOT_FOUND');
  if (plan.isActive !== true) throw new Error('PLAN_NOT_AVAILABLE');
  if (Array.isArray(plan.branchIds) && plan.branchIds.length > 0) {
    const allowed = plan.branchIds.map((b) => String(b)).includes(input.branchId);
    if (!allowed) throw new Error('PLAN_NOT_FOR_BRANCH');
  }

  const branch = await BranchModel.findOne({ _id: input.branchId, isActive: true }).lean();
  if (!branch) throw new Error('BRANCH_NOT_AVAILABLE');

  // Prevent duplicates
  const active = await SubscriptionModel.findOne({ member: member._id, status: 'active' }).lean();
  if (active) throw new Error('SUBSCRIPTION_ALREADY_ACTIVE');
  const pending = await SubscriptionModel.findOne({
    member: member._id,
    status: 'pending_payment',
  }).lean();
  if (pending) throw new Error('SUBSCRIPTION_PENDING');

  const durationDays = plan.durationDays;
  const pricePaise = plan.pricePaise;
  const discountPaise = 0;
  const finalAmountPaise = Math.max(0, pricePaise - discountPaise);
  const startDate = daysFromNow(0);
  const endDate = endOfDay(new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000 - 1));

  let created;
  try {
    created = await SubscriptionModel.create({
      member: member._id,
      plan: plan._id,
      branch: input.branchId,
      status: 'pending_payment',
      startDate,
      endDate,
      autoRenew: false,
      planName: plan.name,
      planSlug: plan.slug,
      durationDays,
      pricePaise,
      discountPaise,
      finalAmountPaise,
      currency: 'INR',
      paymentIds: [],
      createdBy: userId,
      idempotencyKey: input.idempotencyKey,
    });
  } catch (err: unknown) {
    const error = err as { code?: number };
    if (error?.code === 11000) {
      const active = await SubscriptionModel.findOne({
        member: member._id,
        status: 'active',
      }).lean();
      if (active) {
        const e = new Error('SUBSCRIPTION_ALREADY_ACTIVE');
        (e as Error & { cause?: unknown }).cause = err;
        throw e;
      }
      const pending = await SubscriptionModel.findOne({
        member: member._id,
        status: 'pending_payment',
      }).lean();
      if (pending) {
        const e = new Error('SUBSCRIPTION_PENDING');
        (e as Error & { cause?: unknown }).cause = err;
        throw e;
      }
    }
    throw err;
  }

  await audit(
    'subscription.created',
    userId,
    actorRole,
    String(created._id),
    { planId: input.planId, branchId: input.branchId },
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return created.toObject();
}

export async function cancelMySubscription(
  userId: string,
  actorRole: string | undefined,
  subscriptionId: string,
  reason?: string,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  if (!isObjectId(subscriptionId)) throw new Error('INVALID_INPUT');
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  const sub = await SubscriptionModel.findOne({ _id: subscriptionId, member: member._id });
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== 'pending_payment' && sub.status !== 'active')
    throw new Error('SUBSCRIPTION_NOT_CANCELLABLE');
  sub.status = 'cancelled';
  sub.cancelledAt = new Date();
  if (reason) sub.cancellationReason = reason;
  await sub.save();
  await audit(
    'subscription.cancelled',
    userId,
    actorRole,
    String(sub._id),
    { reason },
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return sub.toObject();
}

export async function renewMySubscription(
  userId: string,
  actorRole: string | undefined,
  subscriptionId: string,
  idempotencyKey?: string,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  if (!isObjectId(subscriptionId)) throw new Error('INVALID_INPUT');
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  if (member.status !== 'active') throw new Error('MEMBER_NOT_ACTIVE');

  if (idempotencyKey) {
    const dup = await SubscriptionModel.findOne({
      member: member._id,
      idempotencyKey,
    }).lean();
    if (dup) return dup;
  }

  const existingActive = await SubscriptionModel.findOne({
    member: member._id,
    status: 'active',
  }).lean();
  if (existingActive && String(existingActive._id) !== subscriptionId)
    throw new Error('SUBSCRIPTION_ALREADY_ACTIVE');

  const sub = await SubscriptionModel.findOne({ _id: subscriptionId, member: member._id });
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== 'expired') throw new Error('RENEWAL_NOT_ALLOWED');

  const plan = await MembershipPlanModel.findById(sub.plan).lean();
  if (!plan || plan.isActive !== true) throw new Error('PLAN_NOT_AVAILABLE');
  if (Array.isArray(plan.branchIds) && plan.branchIds.length > 0) {
    const allowed = plan.branchIds.map((b) => String(b)).includes(String(sub.branch));
    if (!allowed) throw new Error('PLAN_NOT_FOR_BRANCH');
  }
  const branch = await BranchModel.findOne({ _id: sub.branch, isActive: true }).lean();
  if (!branch) throw new Error('BRANCH_NOT_AVAILABLE');

  const durationDays = plan.durationDays;
  const pricePaise = plan.pricePaise;
  const discountPaise = 0;
  const finalAmountPaise = Math.max(0, pricePaise - discountPaise);
  const startDate = daysFromNow(0);
  const endDate = endOfDay(new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000 - 1));

  let created;
  try {
    created = await SubscriptionModel.create({
      member: member._id,
      plan: plan._id,
      branch: sub.branch,
      status: 'pending_payment',
      startDate,
      endDate,
      autoRenew: false,
      planName: plan.name,
      planSlug: plan.slug,
      durationDays,
      pricePaise,
      discountPaise,
      finalAmountPaise,
      currency: 'INR',
      paymentIds: [],
      renewedFrom: sub._id,
      createdBy: userId,
      idempotencyKey,
    });
  } catch (err: unknown) {
    if ((err as { code?: number }).code === 11000) {
      const active = await SubscriptionModel.findOne({
        member: member._id,
        status: 'active',
      }).lean();
      if (active) throw new Error('SUBSCRIPTION_ALREADY_ACTIVE', { cause: err });
      const pending = await SubscriptionModel.findOne({
        member: member._id,
        status: 'pending_payment',
      }).lean();
      if (pending) throw new Error('SUBSCRIPTION_PENDING', { cause: err });
    }
    throw err;
  }

  await audit(
    'subscription.renewal_started',
    userId,
    actorRole,
    String(created._id),
    { renewedFrom: String(sub._id) },
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return created.toObject();
}

// Admin
export async function adminListSubscriptions(
  filters: {
    status?: string;
    memberId?: string;
    branchId?: string;
    page?: number;
    limit?: number;
  } = {},
) {
  await applyLazyExpiry();
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const q: Record<string, unknown> = {};
  if (filters.status) q.status = filters.status;
  if (filters.memberId && isObjectId(filters.memberId)) q.member = filters.memberId;
  if (filters.branchId && isObjectId(filters.branchId)) q.branch = filters.branchId;
  const [items, total] = await Promise.all([
    SubscriptionModel.find(q)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    SubscriptionModel.countDocuments(q),
  ]);
  return {
    items,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function adminGetSubscription(id: string) {
  await applyLazyExpiry();
  if (!isObjectId(id)) throw new Error('INVALID_INPUT');
  const sub = await SubscriptionModel.findById(id).lean();
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  return sub;
}

export async function adminUpdateSubscription(
  id: string,
  actorId: string | undefined,
  actorRole: string | undefined,
  input: { status?: string; notes?: string; autoRenew?: boolean },
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  if (!isObjectId(id)) throw new Error('INVALID_INPUT');
  const sub = await SubscriptionModel.findById(id);
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (input.status) {
    const allowed =
      (sub.status === 'active' && input.status === 'paused') ||
      (sub.status === 'paused' && input.status === 'active');
    if (!allowed) throw new Error('STATUS_CHANGE_NOT_ALLOWED');
    if (input.status === 'active') {
      const active = await SubscriptionModel.findOne({
        member: sub.member,
        status: 'active',
        _id: { $ne: sub._id },
      }).lean();
      if (active) throw new Error('SUBSCRIPTION_ALREADY_ACTIVE');
    }
    sub.status = input.status as typeof sub.status;
  }
  if (typeof input.autoRenew === 'boolean') sub.autoRenew = input.autoRenew;
  if (input.notes !== undefined) sub.notes = input.notes;
  await sub.save();
  const auditMeta: Record<string, string | number | boolean | null> = {};
  if (input.status) auditMeta.status = input.status;
  if (typeof input.autoRenew === 'boolean') auditMeta.autoRenew = input.autoRenew;
  if (input.notes !== undefined) auditMeta.notes = input.notes;
  await audit(
    'subscription.updated',
    actorId,
    actorRole,
    String(sub._id),
    auditMeta,
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return sub.toObject();
}

export async function adminActivateSubscription(
  id: string,
  actorId: string | undefined,
  actorRole: string | undefined,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  if (!isObjectId(id)) throw new Error('INVALID_INPUT');
  const sub = await SubscriptionModel.findById(id);
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (sub.status !== 'pending_payment') {
    if (sub.status === 'active') return sub.toObject();
    throw new Error('SUBSCRIPTION_NOT_ACTIVATABLE');
  }
  // Enforce one active per member
  const active = await SubscriptionModel.findOne({
    member: sub.member,
    status: 'active',
    _id: { $ne: sub._id },
  }).lean();
  if (active) throw new Error('SUBSCRIPTION_ALREADY_ACTIVE');
  sub.status = 'active';
  sub.activatedAt = new Date();
  if (!sub.activatedBy && actorId && isObjectId(actorId)) {
    sub.activatedBy = new mongoose.Types.ObjectId(actorId) as never;
  }
  await sub.save();
  await audit(
    'subscription.activated',
    actorId,
    actorRole,
    String(sub._id),
    {},
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return sub.toObject();
}

export async function adminCancelSubscription(
  id: string,
  actorId: string | undefined,
  actorRole: string | undefined,
  reason?: string,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  await applyLazyExpiry();
  if (!isObjectId(id)) throw new Error('INVALID_INPUT');
  const sub = await SubscriptionModel.findById(id);
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (!['pending_payment', 'active', 'paused'].includes(sub.status)) {
    throw new Error('SUBSCRIPTION_NOT_CANCELLABLE');
  }
  sub.status = 'cancelled';
  sub.cancelledAt = new Date();
  if (reason) sub.cancellationReason = reason;
  await sub.save();
  await audit(
    'subscription.cancelled',
    actorId,
    actorRole,
    String(sub._id),
    { reason },
    ctx.requestId,
    ctx.ipHash,
    ctx.userAgent,
  );
  return sub.toObject();
}

export async function adminListExpiring(days = 7) {
  await applyLazyExpiry();
  const now = new Date();
  const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  return SubscriptionModel.find({ status: 'active', endDate: { $gte: now, $lte: end } })
    .sort({ endDate: 1 })
    .lean();
}
