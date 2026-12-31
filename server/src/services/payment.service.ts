import mongoose from 'mongoose';
import crypto from 'node:crypto';
import {
  MemberModel,
  PaymentModel,
  PaymentWebhookEventModel,
  SubscriptionModel,
} from '../models/index.js';
import type { AuditAction } from '../models/auditLog.model.js';
import type { PaymentDocument } from '../models/payment.model.js';
import { BoundedRateLimitStore } from '../middleware/rateLimit.middleware.js';
import { recordAuditEvent } from './audit.service.js';
import { env } from '../config/env.js';
import {
  createRazorpayOrder,
  fetchRazorpayPayment,
  isRazorpayConfigured,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from '../integrations/razorpay.js';

const WEBHOOK_STALE_MS = 5 * 60 * 1000;

function isObjectId(id: string) {
  return mongoose.Types.ObjectId.isValid(id);
}

async function getMemberForUser(userId: string) {
  if (!isObjectId(userId)) return null;
  return MemberModel.findOne({ user: userId }).lean();
}

function auditMeta(ctx: { requestId?: string; ipHash?: string; userAgent?: string }) {
  const meta: Record<string, string> = {};
  if (ctx.requestId) meta.requestId = ctx.requestId;
  if (ctx.ipHash) meta.ipHash = ctx.ipHash;
  if (ctx.userAgent) meta.userAgent = ctx.userAgent;
  return meta;
}

async function audit(
  action: AuditAction,
  actorId: string | undefined,
  actorRole: string | undefined,
  entityId: string | undefined,
  entityType: string,
  metadata: Record<string, unknown> = {},
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  try {
    await recordAuditEvent({
      action,
      outcome: 'success',
      severity: 'info',
      actorId,
      actorRole: actorRole as 'admin' | 'member' | 'trainer' | undefined,
      entityType,
      entityId,
      meta: auditMeta(ctx),
      metadata: metadata as Record<string, string | number | boolean | null>,
    });
  } catch {
    // Audit must never break payment processing.
  }
}

function paymentView(
  payment: Record<string, unknown> | { toObject: () => Record<string, unknown> },
) {
  const plain =
    typeof (payment as { toObject?: unknown }).toObject === 'function'
      ? (payment as { toObject: () => Record<string, unknown> }).toObject()
      : (payment as Record<string, unknown>);
  return plain;
}

type CaptureOutcome =
  | { outcome: 'activated'; subscriptionId: string }
  | { outcome: 'already_active'; subscriptionId: string }
  | { outcome: 'blocked'; subscriptionId: string; reason: string };

/**
 * Applies a verified capture to its subscription.
 *
 * Only two outcomes grant (or preserve) access: a `pending_payment` subscription is activated
 * exactly once, or an already-`active` subscription is left active (idempotent). Every other state
 * means the provider captured money that cannot be safely turned into access, so the caller must
 * surface it as `reconciliation_required` instead of silently leaving the payment captured.
 *
 * All updates are single-document atomic operations so the outcome is correct without a
 * multi-document transaction (the documented local MongoDB setup is a standalone server).
 */
async function applyCaptureToSubscription(payment: {
  _id: unknown;
  subscription: unknown;
}): Promise<CaptureOutcome> {
  const subscriptionId = String(payment.subscription);
  const paymentId = String(payment._id);

  try {
    const activated = await SubscriptionModel.findOneAndUpdate(
      { _id: subscriptionId, status: 'pending_payment' },
      {
        $set: { status: 'active', activatedAt: new Date() },
        $addToSet: { paymentIds: paymentId },
      },
      { returnDocument: 'after' },
    );
    if (activated) return { outcome: 'activated', subscriptionId };
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // Another subscription is already active for this member (unique index); cannot grant access.
    return { outcome: 'blocked', subscriptionId, reason: 'OTHER_ACTIVE_SUBSCRIPTION' };
  }

  const existing = await SubscriptionModel.findById(subscriptionId).lean();
  if (!existing) return { outcome: 'blocked', subscriptionId, reason: 'SUBSCRIPTION_MISSING' };
  if (existing.status === 'active') {
    const has = (existing.paymentIds ?? []).some((id) => String(id) === paymentId);
    if (!has) {
      await SubscriptionModel.updateOne(
        { _id: subscriptionId },
        { $addToSet: { paymentIds: paymentId } },
      );
    }
    return { outcome: 'already_active', subscriptionId };
  }
  return {
    outcome: 'blocked',
    subscriptionId,
    reason: `SUBSCRIPTION_${existing.status.toUpperCase()}`,
  };
}

type SettleVia = 'verify' | 'webhook' | 'reconcile';

interface SettleContext {
  via: SettleVia;
  actorId?: string;
  actorRole?: string;
  orderId?: string;
  ctx?: { requestId?: string; ipHash?: string; userAgent?: string };
}

/**
 * Moves a captured payment into `reconciliation_required` when its subscription cannot be safely
 * activated. The provider capture data (paymentId, capturedAt, verifiedAt) is preserved so the money
 * is never lost from the ledger. Idempotent: re-flagging an already-flagged payment is a no-op.
 */
async function flagPaymentReconciliation(
  paymentId: string,
  reason: string,
  via: SettleVia,
): Promise<PaymentDocument | null> {
  const boundedReason = reason.slice(0, 200);
  return PaymentModel.findOneAndUpdate(
    { _id: paymentId, status: { $in: ['captured', 'authorized'] } },
    {
      $set: {
        status: 'reconciliation_required',
        reconciliationReason: boundedReason,
        reconciliationAt: new Date(),
      },
      $unset: { reconciliationResolvedAt: 1, reconciliationResolution: 1 },
      $push: {
        statusHistory: {
          status: 'reconciliation_required',
          at: new Date(),
          via,
          reason: boundedReason,
        },
      },
    },
    { returnDocument: 'after' },
  );
}

/**
 * Returns a previously flagged payment to `captured` once its subscription is active again (for
 * example an admin re-activated it). Idempotent and auditable.
 */
async function resolvePaymentReconciliation(
  paymentId: string,
  resolution: string,
  via: SettleVia,
): Promise<PaymentDocument | null> {
  const bounded = resolution.slice(0, 200);
  return PaymentModel.findOneAndUpdate(
    { _id: paymentId, status: 'reconciliation_required' },
    {
      $set: {
        status: 'captured',
        reconciliationResolvedAt: new Date(),
        reconciliationResolution: bounded,
      },
      $unset: { reconciliationReason: 1, reconciliationAt: 1 },
      $push: { statusHistory: { status: 'captured', at: new Date(), via, reason: bounded } },
    },
    { returnDocument: 'after' },
  );
}

/**
 * Settles a provider-verified capture.
 *
 * Used by both the client `/payments/verify` callback and the signed webhook so the two paths share
 * one state machine and cannot diverge. Repeated calls (duplicate webhooks, verify replays) are
 * safe: the `created`/`failed` → `captured` transition is a single atomic conditional update, and
 * activation is idempotent. A capture that cannot grant access is flagged for reconciliation rather
 * than left silently captured or marked failed.
 */
async function settleCapturedPayment(
  paymentId: string,
  provider: { paymentId: string; signature?: string },
  settleCtx: SettleContext,
): Promise<PaymentDocument> {
  const now = new Date();
  const found = await PaymentModel.findById(paymentId);
  if (!found) throw new Error('PAYMENT_NOT_FOUND');

  if (found.paymentId && found.paymentId !== provider.paymentId) {
    throw new Error('PAYMENT_MISMATCH');
  }
  if (found.status === 'refunded' || found.status === 'partially_refunded') {
    throw new Error('PAYMENT_ALREADY_PROCESSED');
  }

  let payment = found;
  let transitionedToCaptured = false;

  if (payment.status === 'created' || payment.status === 'failed') {
    const captured = await PaymentModel.findOneAndUpdate(
      { _id: paymentId, status: { $in: ['created', 'failed'] } },
      {
        $set: {
          paymentId: provider.paymentId,
          ...(provider.signature ? { signature: provider.signature } : {}),
          status: 'captured',
          capturedAt: now,
          verifiedAt: now,
        },
        $unset: {
          failedAt: 1,
          errorCode: 1,
          errorDescription: 1,
          reconciliationReason: 1,
          reconciliationAt: 1,
        },
        $push: { statusHistory: { status: 'captured', at: now, via: settleCtx.via } },
      },
      { returnDocument: 'after' },
    ).catch((error: unknown) => {
      // Another order already claimed this provider payment id (unique index).
      if ((error as { code?: number }).code === 11000) {
        throw new Error('PAYMENT_ALREADY_USED', { cause: error });
      }
      throw error;
    });
    if (captured) {
      payment = captured;
      transitionedToCaptured = true;
    } else {
      const reloaded = await PaymentModel.findById(paymentId);
      if (!reloaded) throw new Error('PAYMENT_NOT_FOUND');
      if (reloaded.paymentId && reloaded.paymentId !== provider.paymentId) {
        throw new Error('PAYMENT_MISMATCH');
      }
      payment = reloaded;
    }
  }

  if (payment.status === 'reconciliation_required') {
    const outcome = await applyCaptureToSubscription(payment);
    if (outcome.outcome === 'activated' || outcome.outcome === 'already_active') {
      const resolved = await resolvePaymentReconciliation(
        String(payment._id),
        'SUBSCRIPTION_ACTIVE',
        settleCtx.via,
      );
      if (resolved) {
        await audit(
          'payment.reconciled',
          settleCtx.actorId,
          settleCtx.actorRole,
          String(resolved._id),
          'payment',
          { via: settleCtx.via, resolution: 'SUBSCRIPTION_ACTIVE' },
          settleCtx.ctx,
        );
        return resolved;
      }
    }
    return payment;
  }

  if (payment.status !== 'captured' && payment.status !== 'authorized') {
    throw new Error('PAYMENT_ALREADY_PROCESSED');
  }

  const outcome = await applyCaptureToSubscription(payment);
  if (outcome.outcome === 'blocked') {
    const flagged = await flagPaymentReconciliation(
      String(payment._id),
      outcome.reason,
      settleCtx.via,
    );
    if (transitionedToCaptured) {
      await audit(
        'payment.verified',
        settleCtx.actorId,
        settleCtx.actorRole,
        String(payment._id),
        'payment',
        {
          via: settleCtx.via,
          orderId: settleCtx.orderId,
          paymentId: provider.paymentId,
          reconciliation: true,
        },
        settleCtx.ctx,
      );
    }
    if (flagged) {
      await audit(
        'payment.reconciliation_required',
        settleCtx.actorId,
        settleCtx.actorRole,
        String(flagged._id),
        'payment',
        { via: settleCtx.via, reason: outcome.reason, orderId: settleCtx.orderId },
        settleCtx.ctx,
      );
      return flagged;
    }
    return (await PaymentModel.findById(payment._id)) ?? payment;
  }

  if (transitionedToCaptured) {
    await audit(
      'payment.verified',
      settleCtx.actorId,
      settleCtx.actorRole,
      String(payment._id),
      'payment',
      { via: settleCtx.via, orderId: settleCtx.orderId, paymentId: provider.paymentId },
      settleCtx.ctx,
    );
  }
  return payment;
}

export function getPaymentConfig() {
  const enabled = isRazorpayConfigured(env) && env.RAZORPAY_MODE === 'test';
  return {
    enabled,
    keyId: enabled ? env.RAZORPAY_KEY_ID : null,
    mode: env.RAZORPAY_MODE,
  };
}

export async function createPaymentOrder(
  userId: string,
  actorRole: string | undefined,
  subscriptionId: string,
  idempotencyKey: string,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  if (!isObjectId(subscriptionId)) throw new Error('INVALID_INPUT');
  const key = idempotencyKey.trim();
  if (key.length < 8 || key.length > 128) {
    throw new Error('IDEMPOTENCY_KEY_REQUIRED');
  }
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  if (member.status !== 'active') throw new Error('MEMBER_NOT_ACTIVE');

  const sub = await SubscriptionModel.findById(subscriptionId);
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (String(sub.member) !== String(member._id)) throw new Error('FORBIDDEN');

  // Idempotency is scoped to the authenticated member. A key belonging to another member or
  // subscription must never return an unrelated payment.
  const existingPayment = await PaymentModel.findOne({
    member: member._id,
    idempotencyKey: key,
  }).lean();
  if (existingPayment) {
    if (
      existingPayment.status === 'created' &&
      existingPayment.orderId &&
      String(existingPayment.subscription) === String(sub._id)
    ) {
      return existingPayment;
    }
    throw new Error('PAYMENT_IDEMPOTENT_REPLAY');
  }

  if (sub.status !== 'pending_payment') throw new Error('SUBSCRIPTION_NOT_PAYABLE');

  const open = await PaymentModel.findOne({ subscription: sub._id, status: 'created' }).lean();
  if (open) throw new Error('PAYMENT_ALREADY_OPEN');

  if (!getPaymentConfig().enabled) {
    throw new Error('PAYMENT_NOT_CONFIGURED');
  }

  const receipt = `sub_${String(sub._id).slice(-12)}_${Date.now().toString().slice(-8)}`;
  const order = await createRazorpayOrder(env, {
    amountPaise: sub.finalAmountPaise,
    currency: 'INR',
    receipt,
    notes: {
      subscriptionId: String(sub._id),
      memberId: String(member._id),
      planId: String(sub.plan),
    },
  });

  if (
    !order ||
    typeof order.id !== 'string' ||
    order.id.trim().length === 0 ||
    order.amount !== sub.finalAmountPaise ||
    order.currency !== 'INR'
  ) {
    throw new Error('PAYMENT_PROVIDER_INVALID_RESPONSE');
  }

  let payment;
  try {
    payment = await PaymentModel.create({
      subscription: sub._id,
      member: member._id,
      branch: sub.branch,
      provider: 'razorpay',
      orderId: order.id,
      status: 'created',
      amountPaise: sub.finalAmountPaise,
      currency: 'INR',
      receipt,
      notes: order.notes,
      idempotencyKey: key,
      createdBy: userId,
    });
  } catch (err: unknown) {
    const error = err as { code?: number };
    if (error?.code === 11000) {
      const byOrder = await PaymentModel.findOne({ orderId: order.id }).lean();
      if (byOrder) return byOrder;
      const byKey = await PaymentModel.findOne({
        member: member._id,
        idempotencyKey: key,
      }).lean();
      if (byKey) return byKey;
      // The unique open-payment index rejected a concurrent request.
      throw new Error('PAYMENT_ALREADY_OPEN', { cause: err });
    }
    throw err;
  }

  await audit(
    'payment.order_created',
    userId,
    actorRole,
    String(payment._id),
    'payment',
    { orderId: order.id, subscriptionId: String(sub._id) },
    ctx,
  );
  return paymentView(payment);
}

export async function verifyPayment(
  userId: string,
  actorRole: string | undefined,
  input: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string },
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  if (!getPaymentConfig().enabled) throw new Error('PAYMENT_NOT_CONFIGURED');

  const payment = await PaymentModel.findOne({ orderId: input.razorpay_order_id });
  if (!payment) throw new Error('PAYMENT_NOT_FOUND');
  if (String(payment.member) !== String(member._id)) throw new Error('FORBIDDEN');

  const valid = verifyRazorpaySignature({
    orderId: input.razorpay_order_id,
    paymentId: input.razorpay_payment_id,
    signature: input.razorpay_signature,
    keySecret: env.RAZORPAY_KEY_SECRET,
  });
  if (!valid) {
    // Do not mutate the payment: an unauthenticated caller must not be able to mark another
    // member's open payment as failed.
    await audit(
      'payment.failed',
      userId,
      actorRole,
      String(payment._id),
      'payment',
      { orderId: input.razorpay_order_id, reason: 'SIGNATURE_INVALID' },
      ctx,
    );
    throw new Error('PAYMENT_SIGNATURE_INVALID');
  }

  if (payment.status === 'created' || payment.status === 'failed') {
    // Signature verification is authoritative. When the provider snapshot is available, cross-check
    // the amount/order so a signature for a different order can never settle this payment.
    try {
      const provider = (await fetchRazorpayPayment(env, input.razorpay_payment_id)) as {
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
      } | null;
      if (provider && typeof provider === 'object') {
        if (provider.order_id && provider.order_id !== input.razorpay_order_id) {
          throw new Error('PAYMENT_MISMATCH');
        }
        if (typeof provider.amount === 'number' && provider.amount !== payment.amountPaise) {
          throw new Error('PAYMENT_MISMATCH');
        }
        if (provider.currency && provider.currency !== payment.currency) {
          throw new Error('PAYMENT_MISMATCH');
        }
        if (provider.status && !['captured', 'authorized'].includes(provider.status)) {
          throw new Error('PAYMENT_NOT_CAPTURED');
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'PAYMENT_MISMATCH') throw error;
      if (error instanceof Error && error.message === 'PAYMENT_NOT_CAPTURED') throw error;
      // Provider lookups are a secondary check; the signed checkout response remains authoritative.
    }
  }

  const settled = await settleCapturedPayment(
    String(payment._id),
    { paymentId: input.razorpay_payment_id, signature: input.razorpay_signature },
    { via: 'verify', actorId: userId, actorRole, orderId: input.razorpay_order_id, ctx },
  );
  return paymentView(settled);
}

export async function listMyPayments(userId: string) {
  const member = await getMemberForUser(userId);
  if (!member) return [];
  return PaymentModel.find({ member: member._id }).sort({ createdAt: -1 }).lean();
}

export async function getMyPayment(userId: string, paymentId: string) {
  if (!isObjectId(paymentId)) throw new Error('INVALID_INPUT');
  const member = await getMemberForUser(userId);
  if (!member) throw new Error('MEMBER_PROFILE_NOT_FOUND');
  const p = await PaymentModel.findOne({ _id: paymentId, member: member._id }).lean();
  if (!p) throw new Error('PAYMENT_NOT_FOUND');
  return p;
}

type WebhookPaymentEntity = {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  error_code?: string;
  error_description?: string;
  notes?: Record<string, unknown>;
};

type RazorpayWebhookPayload = {
  event?: string;
  event_id?: string;
  id?: string;
  payload?: {
    payment?: { entity?: WebhookPaymentEntity };
    order?: { entity?: { id?: string; amount?: number; currency?: string; status?: string } };
  };
};

function webhookFailure(
  reason:
    | 'INVALID_PAYLOAD'
    | 'SIGNATURE_INVALID'
    | 'ASSOCIATION_MISMATCH'
    | 'PROCESSING_ERROR'
    | 'EVENT_ID_REUSED',
) {
  return { ok: false as const, reason };
}

async function claimWebhookEvent(eventId: string, event: string, payloadHash: string) {
  const now = new Date();
  const existing = await PaymentWebhookEventModel.findOne({ eventId }).lean();
  if (existing) {
    if (existing.payloadHash && existing.payloadHash !== payloadHash) {
      return { state: 'reused' as const };
    }
    if (existing.processed) return { state: 'duplicate' as const };
  }

  try {
    const created = await PaymentWebhookEventModel.create({
      eventId,
      event,
      payloadHash,
      processed: false,
      processing: false,
    });
    const claimed = await PaymentWebhookEventModel.findOneAndUpdate(
      { _id: created._id, processed: false, processing: false },
      { $set: { processing: true, processingStartedAt: now } },
      { returnDocument: 'after' },
    );
    if (claimed) return { state: 'claimed' as const, record: claimed };
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  const claimed = await PaymentWebhookEventModel.findOneAndUpdate(
    {
      eventId,
      processed: false,
      $or: [
        { processing: false },
        { processingStartedAt: { $lt: new Date(Date.now() - WEBHOOK_STALE_MS) } },
      ],
    },
    { $set: { processing: true, processingStartedAt: now } },
    { returnDocument: 'after' },
  );
  if (claimed) return { state: 'claimed' as const, record: claimed };
  return { state: 'duplicate' as const };
}

/**
 * Bounds how many invalid-signature webhook events we persist per caller.
 *
 * Forged deliveries are unauthenticated, so an attacker could otherwise flood the audit collection
 * with unbounded records. We still record the first N per caller per minute (so operators can see an
 * attack start), then silently drop the rest. The store is keyed by hashed IP and bounded in memory.
 */
const invalidWebhookAuditStore = new BoundedRateLimitStore(env.RATE_LIMIT_MAX_KEYS);
const INVALID_WEBHOOK_AUDIT_WINDOW_MS = 60_000;

function shouldAuditInvalidWebhook(key: string): boolean {
  if (env.WEBHOOK_INVALID_AUDIT_MAX <= 0) return false;
  const result = invalidWebhookAuditStore.consume(
    key,
    INVALID_WEBHOOK_AUDIT_WINDOW_MS,
    env.WEBHOOK_INVALID_AUDIT_MAX,
  );
  return result.allowed;
}

export async function handleRazorpayWebhook(
  rawBody: string | Buffer,
  signature: string | undefined | null,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
) {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  let payload: RazorpayWebhookPayload;
  try {
    payload = JSON.parse(bodyStr) as RazorpayWebhookPayload;
  } catch {
    return webhookFailure('INVALID_PAYLOAD');
  }

  if (!payload || typeof payload !== 'object') {
    return webhookFailure('INVALID_PAYLOAD');
  }

  const sigValid = verifyRazorpayWebhookSignature({
    body: rawBody,
    signature,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  });
  if (!sigValid) {
    // entityId is intentionally omitted: an event name is not an ObjectId and passing it would make
    // Mongoose reject the audit record (the write is best-effort and would be swallowed silently).
    if (shouldAuditInvalidWebhook(ctx.ipHash ?? 'unknown')) {
      await audit(
        'payment.webhook_received',
        undefined,
        undefined,
        undefined,
        'payment_webhook',
        {
          event: typeof payload.event === 'string' ? payload.event : 'unknown',
          valid: false,
        },
        ctx,
      );
    }
    return webhookFailure('SIGNATURE_INVALID');
  }

  const event = typeof payload.event === 'string' ? payload.event : 'unknown';
  const eventId =
    (typeof payload.event_id === 'string' && payload.event_id) ||
    (typeof payload.id === 'string' && payload.id) ||
    crypto.createHash('sha256').update(bodyStr).digest('hex');
  if (eventId.length > 200) return webhookFailure('INVALID_PAYLOAD');

  const payloadHash = crypto.createHash('sha256').update(bodyStr).digest('hex');
  const claim = await claimWebhookEvent(eventId, event, payloadHash);
  if (claim.state === 'duplicate') return { ok: true as const, duplicate: true };
  if (claim.state === 'reused') return webhookFailure('EVENT_ID_REUSED');

  const record = claim.record;

  try {
    const paymentEntity = payload.payload?.payment?.entity;
    const orderEntity = payload.payload?.order?.entity;
    const paymentOrderId = paymentEntity?.order_id;
    const paymentId = paymentEntity?.id;
    const orderId = paymentOrderId || orderEntity?.id;

    if (paymentOrderId && orderEntity?.id && paymentOrderId !== orderEntity.id) {
      throw new Error('ASSOCIATION_MISMATCH');
    }

    if (event === 'payment.captured' || event === 'order.paid') {
      if (!paymentEntity || !paymentOrderId || !paymentId) {
        throw new Error('ASSOCIATION_MISMATCH');
      }
      if (
        typeof paymentEntity.amount === 'number' &&
        typeof orderEntity?.amount === 'number' &&
        paymentEntity.amount !== orderEntity.amount
      ) {
        throw new Error('ASSOCIATION_MISMATCH');
      }
      if (paymentEntity.currency && paymentEntity.currency !== 'INR') {
        throw new Error('ASSOCIATION_MISMATCH');
      }
      if (paymentEntity.status && paymentEntity.status !== 'captured') {
        throw new Error('ASSOCIATION_MISMATCH');
      }

      const payment = await PaymentModel.findOne({ orderId: paymentOrderId });
      if (!payment) throw new Error('ASSOCIATION_MISMATCH');

      if (payment.paymentId && payment.paymentId !== paymentId) {
        throw new Error('ASSOCIATION_MISMATCH');
      }
      if (
        (typeof paymentEntity.amount === 'number' &&
          paymentEntity.amount !== payment.amountPaise) ||
        (paymentEntity.currency && paymentEntity.currency !== payment.currency)
      ) {
        throw new Error('ASSOCIATION_MISMATCH');
      }

      record.orderId = paymentOrderId;
      record.paymentId = paymentId;
      record.subscriptionId = payment.subscription;
      record.memberId = payment.member;

      // Share the exact state machine used by the client verify callback so the two capture paths
      // can never diverge. Handles first capture, duplicate delivery, and out-of-order capture after
      // a cancellation (which is flagged for reconciliation instead of being lost).
      await settleCapturedPayment(
        String(payment._id),
        { paymentId },
        { via: 'webhook', orderId: paymentOrderId, ctx },
      );
    } else if (event === 'payment.failed') {
      if (!paymentEntity || !orderId) throw new Error('ASSOCIATION_MISMATCH');
      const payment = await PaymentModel.findOne({ orderId });
      if (!payment) throw new Error('ASSOCIATION_MISMATCH');
      if (
        (typeof paymentEntity.amount === 'number' &&
          paymentEntity.amount !== payment.amountPaise) ||
        (paymentEntity.currency && paymentEntity.currency !== payment.currency)
      ) {
        throw new Error('ASSOCIATION_MISMATCH');
      }

      record.orderId = orderId;
      if (paymentId) record.paymentId = paymentId;
      record.subscriptionId = payment.subscription;
      record.memberId = payment.member;

      const failed = await PaymentModel.updateOne(
        { _id: payment._id, status: 'created' },
        {
          $set: {
            status: 'failed',
            failedAt: new Date(),
            errorCode: paymentEntity.error_code?.slice(0, 100),
            errorDescription: paymentEntity.error_description?.slice(0, 500),
          },
        },
      );
      if (failed.modifiedCount > 0) {
        await audit('payment.failed', undefined, undefined, String(payment._id), 'payment', {
          via: 'webhook',
          orderId,
          paymentId,
        });
      }
    }

    record.processed = true;
    record.processedAt = new Date();
    record.processing = false;
    record.signatureValid = true;
    record.processingError = undefined;
    await record.save();
    await audit(
      'payment.webhook_processed',
      undefined,
      undefined,
      record._id.toString(),
      'payment_webhook',
      { event },
    );
    return { ok: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'PROCESSING_ERROR';
    const mismatch = message === 'ASSOCIATION_MISMATCH' || message === 'PAYMENT_ALREADY_USED';
    record.processing = false;
    record.processingError = message;
    record.processed = mismatch;
    record.processedAt = mismatch ? new Date() : undefined;
    await record.save();
    if (mismatch) return webhookFailure('ASSOCIATION_MISMATCH');
    return webhookFailure('PROCESSING_ERROR');
  }
}

export async function adminListPayments(
  filters: { status?: string; memberId?: string; page?: number; limit?: number } = {},
) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const q: Record<string, unknown> = {};
  if (filters.status) q.status = filters.status;
  if (filters.memberId && isObjectId(filters.memberId)) q.member = filters.memberId;
  const [items, total] = await Promise.all([
    PaymentModel.find(q)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PaymentModel.countDocuments(q),
  ]);
  return {
    items,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

/**
 * Safe, explicit projections for reconciliation output.
 *
 * The payment projection deliberately omits `signature`, `notes` and `idempotencyKey`: a report
 * must never leak provider signatures or raw payloads even to an admin.
 */
const RECONCILIATION_PAYMENT_FIELDS =
  '_id subscription member branch status amountPaise currency orderId paymentId receipt capturedAt verifiedAt failedAt reconciliationReason reconciliationAt reconciliationResolvedAt reconciliationResolution statusHistory createdAt updatedAt';

const RECONCILIATION_SUBSCRIPTION_FIELDS =
  '_id member plan branch status planName startDate endDate finalAmountPaise paymentIds activatedAt cancelledAt createdAt';

/**
 * A captured payment is "drifted" when the membership it paid for is not active and the payment was
 * never applied to it (its id is absent from `paymentIds`). A payment applied and then legitimately
 * cancelled/expired is therefore correctly excluded.
 */
function isDriftedCapture(
  payment: { _id: unknown; subscription: unknown },
  subscription: { status?: string; paymentIds?: unknown[] } | undefined,
): boolean {
  if (!subscription) return true;
  if (subscription.status === 'active') return false;
  return !(subscription.paymentIds ?? []).some((id) => String(id) === String(payment._id));
}

export interface ReconciliationReport {
  generatedAt: string;
  bounded: boolean;
  summary: { flagged: number; driftedCaptured: number; activeWithoutCapture: number };
  flagged: Record<string, unknown>[];
  driftedCaptured: Record<string, unknown>[];
  activeWithoutCapture: Record<string, unknown>[];
}

/**
 * Read-only reconciliation report for admins. Bounded by `limit` so it can never scan the whole
 * collection; `bounded` flags when results may have been truncated.
 */
export async function getReconciliationReport(limit = 100): Promise<ReconciliationReport> {
  const boundedLimit = Math.min(200, Math.max(1, Math.floor(limit)));

  const [flagged, capturedRecent] = await Promise.all([
    PaymentModel.find({ status: 'reconciliation_required' })
      .sort({ reconciliationAt: -1, createdAt: -1 })
      .limit(boundedLimit)
      .select(RECONCILIATION_PAYMENT_FIELDS)
      .lean(),
    PaymentModel.find({ status: { $in: ['captured', 'authorized'] } })
      .sort({ createdAt: -1 })
      .limit(boundedLimit)
      .select(RECONCILIATION_PAYMENT_FIELDS)
      .lean(),
  ]);

  const subIds = Array.from(new Set(capturedRecent.map((p) => String(p.subscription))));
  const subs = await SubscriptionModel.find({ _id: { $in: subIds } })
    .select(RECONCILIATION_SUBSCRIPTION_FIELDS)
    .lean();
  const subById = new Map(subs.map((s) => [String(s._id), s]));
  const driftedCaptured = capturedRecent.filter((p) =>
    isDriftedCapture(p, subById.get(String(p.subscription))),
  );

  const activeRecent = await SubscriptionModel.find({ status: 'active' })
    .sort({ activatedAt: -1, createdAt: -1 })
    .limit(boundedLimit)
    .select(RECONCILIATION_SUBSCRIPTION_FIELDS)
    .lean();
  const activeIds = activeRecent.map((s) => s._id);
  const paidSubIds = new Set(
    (
      await PaymentModel.find({
        subscription: { $in: activeIds },
        status: { $in: ['captured', 'authorized'] },
      })
        .select('subscription')
        .lean()
    ).map((p) => String(p.subscription)),
  );
  const activeWithoutCapture = activeRecent.filter((s) => !paidSubIds.has(String(s._id)));

  return {
    generatedAt: new Date().toISOString(),
    bounded: true,
    summary: {
      flagged: flagged.length,
      driftedCaptured: driftedCaptured.length,
      activeWithoutCapture: activeWithoutCapture.length,
    },
    flagged,
    driftedCaptured,
    activeWithoutCapture,
  };
}

export interface ReconciliationRunSummary {
  scanned: number;
  resolved: number;
  flagged: number;
  activated: number;
  reviewed: number;
}

/**
 * Idempotent, auditable reconciliation pass.
 *
 * Safe repairs only, bounded by `RECONCILIATION_BATCH_LIMIT`:
 *  1. flagged payments whose subscription is now active are returned to `captured`;
 *  2. captured payments whose subscription can no longer grant access are flagged;
 *  3. captured payments for a still-`pending_payment` subscription are applied.
 *
 * It never issues refunds or captures money — those require an explicit human decision. Running it
 * twice produces no additional changes.
 */
export async function runReconciliation(
  actorId: string | undefined,
  actorRole: string | undefined,
  ctx: { requestId?: string; ipHash?: string; userAgent?: string } = {},
): Promise<ReconciliationRunSummary> {
  const limit = env.RECONCILIATION_BATCH_LIMIT;
  const summary: ReconciliationRunSummary = {
    scanned: 0,
    resolved: 0,
    flagged: 0,
    activated: 0,
    reviewed: 0,
  };

  const flaggedPayments = await PaymentModel.find({ status: 'reconciliation_required' })
    .sort({ reconciliationAt: 1 })
    .limit(limit);
  for (const payment of flaggedPayments) {
    summary.scanned += 1;
    const outcome = await applyCaptureToSubscription(payment);
    if (outcome.outcome === 'activated' || outcome.outcome === 'already_active') {
      const resolved = await resolvePaymentReconciliation(
        String(payment._id),
        'SUBSCRIPTION_ACTIVE',
        'reconcile',
      );
      if (resolved) {
        summary.resolved += 1;
        await audit(
          'payment.reconciled',
          actorId,
          actorRole,
          String(resolved._id),
          'payment',
          { via: 'reconcile', resolution: 'SUBSCRIPTION_ACTIVE' },
          ctx,
        );
      }
    } else {
      summary.reviewed += 1;
    }
  }

  const capturedPayments = await PaymentModel.find({
    status: { $in: ['captured', 'authorized'] },
  })
    .sort({ createdAt: 1 })
    .limit(limit);
  for (const payment of capturedPayments) {
    summary.scanned += 1;
    const sub = await SubscriptionModel.findById(payment.subscription)
      .select('status paymentIds')
      .lean();
    if (sub && sub.status === 'active') continue;
    if (!isDriftedCapture(payment, sub ?? undefined)) continue;

    if (sub && sub.status === 'pending_payment') {
      const outcome = await applyCaptureToSubscription(payment);
      if (outcome.outcome === 'activated' || outcome.outcome === 'already_active') {
        summary.activated += 1;
        continue;
      }
      await flagPaymentReconciliation(String(payment._id), outcome.reason, 'reconcile');
      summary.flagged += 1;
      continue;
    }

    const reason = sub ? `SUBSCRIPTION_${sub.status.toUpperCase()}` : 'SUBSCRIPTION_MISSING';
    const flagged = await flagPaymentReconciliation(String(payment._id), reason, 'reconcile');
    if (flagged) {
      summary.flagged += 1;
      await audit(
        'payment.reconciliation_required',
        actorId,
        actorRole,
        String(flagged._id),
        'payment',
        { via: 'reconcile', reason },
        ctx,
      );
    }
  }

  await audit(
    'payment.reconciliation_run',
    actorId,
    actorRole,
    actorId ?? '',
    'payment',
    {
      resolved: summary.resolved,
      flagged: summary.flagged,
      activated: summary.activated,
      reviewed: summary.reviewed,
    },
    ctx,
  );

  return summary;
}
