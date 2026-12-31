import { apiClient } from './apiClient';
import { authApi } from './auth';

export type Payment = {
  id: string;
  subscriptionId: string;
  memberId: string;
  branchId: string;
  provider: 'razorpay';
  orderId?: string;
  paymentId?: string;
  status:
    | 'created'
    | 'authorized'
    | 'captured'
    | 'reconciliation_required'
    | 'failed'
    | 'refunded'
    | 'partially_refunded';
  amountPaise: number;
  currency: 'INR';
  receipt?: string;
  errorCode?: string;
  errorDescription?: string;
  verifiedAt?: string;
  capturedAt?: string;
  failedAt?: string;
  refundedAt?: string;
  reconciliationReason?: string;
  reconciliationAt?: string;
  reconciliationResolvedAt?: string;
  reconciliationResolution?: string;
  statusHistory?: Array<{
    status: string;
    at: string;
    via?: string;
    reason?: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type PaymentConfig = {
  enabled: boolean;
  keyId: string | null;
  mode: 'test' | 'live';
};

export function getPaymentConfig() {
  return authApi.withAuth((headers) =>
    apiClient.get<PaymentConfig>('/payments/config', { headers }),
  );
}

export function createOrder(subscriptionId: string, idempotencyKey: string) {
  return authApi.withAuth((headers) =>
    apiClient.post<Payment>(
      '/payments/orders',
      { subscriptionId },
      { headers: { ...headers, 'Idempotency-Key': idempotencyKey } },
    ),
  );
}

export function verifyPayment(payload: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}) {
  return authApi.withAuth((headers) =>
    apiClient.post<Payment>('/payments/verify', payload, { headers }),
  );
}

export async function getMyPayments() {
  const result = await authApi.withAuth((headers) =>
    apiClient.get<{ items: Payment[] }>('/payments/me', { headers }),
  );
  return result.items;
}
