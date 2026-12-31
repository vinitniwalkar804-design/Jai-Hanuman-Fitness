import type { SubscriptionDocument } from '../models/subscription.model.js';

function toId(value: unknown) {
  if (!value) return undefined;
  if (typeof value === 'object' && value !== null && '_id' in value) {
    const id = (value as { _id: unknown })._id;
    return String(id);
  }
  return String(value);
}

export function serializeSubscription(doc: SubscriptionDocument | Record<string, unknown>) {
  const subscription = doc as SubscriptionDocument & Record<string, unknown>;
  return {
    id: String(subscription._id),
    memberId: toId(subscription.member),
    planId: toId(subscription.plan),
    branchId: toId(subscription.branch),
    status: subscription.status,
    startDate: subscription.startDate,
    endDate: subscription.endDate,
    autoRenew: subscription.autoRenew,
    planName: subscription.planName,
    planSlug: subscription.planSlug,
    durationDays: subscription.durationDays,
    pricePaise: subscription.pricePaise,
    discountPaise: subscription.discountPaise,
    finalAmountPaise: subscription.finalAmountPaise,
    currency: subscription.currency,
    paymentIds: Array.isArray(subscription.paymentIds)
      ? subscription.paymentIds.map((p) => toId(p))
      : [],
    renewedFrom: toId(subscription.renewedFrom),
    cancellationReason: subscription.cancellationReason,
    cancelledAt: subscription.cancelledAt,
    activatedAt: subscription.activatedAt,
    expiredAt: subscription.expiredAt,
    notes: subscription.notes,
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt,
  };
}

export function serializeSubscriptions(
  list: Array<SubscriptionDocument | Record<string, unknown>>,
) {
  return list.map((item) => serializeSubscription(item));
}
