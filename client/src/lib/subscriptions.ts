import { apiClient } from './apiClient';
import { authApi } from './auth';

export type Subscription = {
  id: string;
  memberId: string;
  planId: string;
  branchId: string;
  status: 'pending_payment' | 'active' | 'expired' | 'cancelled' | 'paused' | 'refunded';
  startDate: string;
  endDate: string;
  autoRenew: boolean;
  planName: string;
  planSlug: string;
  durationDays: number;
  pricePaise: number;
  discountPaise: number;
  finalAmountPaise: number;
  currency: 'INR';
  paymentIds: string[];
  renewedFrom?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  activatedAt?: string;
  expiredAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export async function getMySubscriptions() {
  const result = await authApi.withAuth((headers) =>
    apiClient.get<{ items: Subscription[] }>('/subscriptions/me', { headers }),
  );
  return result.items;
}

export function getMyCurrentSubscription() {
  return authApi.withAuth((headers) =>
    apiClient.get<Subscription | null>('/subscriptions/me/current', { headers }),
  );
}

export function createSubscription(input: {
  planId: string;
  branchId: string;
  idempotencyKey?: string;
}) {
  return authApi.withAuth((headers) =>
    apiClient.post<Subscription>('/subscriptions', input, { headers }),
  );
}

export function renewSubscription(id: string, idempotencyKey?: string) {
  return authApi.withAuth((headers) =>
    apiClient.post<Subscription>(`/subscriptions/${id}/renew`, { idempotencyKey }, { headers }),
  );
}

export function cancelSubscription(id: string, reason?: string) {
  return authApi.withAuth((headers) =>
    apiClient.post<Subscription>(`/subscriptions/${id}/cancel`, { reason }, { headers }),
  );
}
