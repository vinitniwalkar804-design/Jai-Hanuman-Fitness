import type { PaymentDocument } from '../models/payment.model.js';

function toId(value: unknown) {
  if (!value) return undefined;
  if (typeof value === 'object' && value !== null && '_id' in value) {
    const id = (value as { _id: unknown })._id;
    return String(id);
  }
  return String(value);
}

export function serializePayment(doc: PaymentDocument | Record<string, unknown>) {
  const payment = doc as PaymentDocument & Record<string, unknown>;
  return {
    id: String(payment._id),
    subscriptionId: toId(payment.subscription),
    memberId: toId(payment.member),
    branchId: toId(payment.branch),
    provider: payment.provider,
    orderId: payment.orderId,
    paymentId: payment.paymentId,
    status: payment.status,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    receipt: payment.receipt,
    errorCode: payment.errorCode,
    errorDescription: payment.errorDescription,
    verifiedAt: payment.verifiedAt,
    capturedAt: payment.capturedAt,
    failedAt: payment.failedAt,
    refundedAt: payment.refundedAt,
    reconciliationReason: payment.reconciliationReason,
    reconciliationAt: payment.reconciliationAt,
    reconciliationResolvedAt: payment.reconciliationResolvedAt,
    reconciliationResolution: payment.reconciliationResolution,
    statusHistory: Array.isArray(payment.statusHistory)
      ? payment.statusHistory.map((event) => ({
          status: event.status,
          at: event.at,
          via: event.via,
          reason: event.reason,
        }))
      : [],
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

export function serializePayments(list: Array<PaymentDocument | Record<string, unknown>>) {
  return list.map((item) => serializePayment(item));
}
