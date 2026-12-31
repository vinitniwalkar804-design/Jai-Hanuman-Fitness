import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';

export type SubscriptionStatus =
  'pending_payment' | 'active' | 'expired' | 'cancelled' | 'paused' | 'refunded';

export type AdminSubscription = {
  id: string;
  memberId: string;
  planId: string;
  branchId: string;
  status: SubscriptionStatus;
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

export type SubscriptionPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type SubscriptionListResult = {
  items: AdminSubscription[];
  pagination: SubscriptionPagination;
};

export type SubscriptionListParams = {
  status?: SubscriptionStatus;
  memberId?: string;
  branchId?: string;
  page?: number;
  limit?: number;
};

function queryString(params: SubscriptionListParams): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }

  const value = search.toString();
  return value ? `?${value}` : '';
}

export async function listSubscriptions(
  params: SubscriptionListParams = {},
): Promise<SubscriptionListResult> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<SubscriptionListResult>(`/subscriptions${queryString(params)}`, { headers }),
  );
}

export async function getSubscription(id: string): Promise<AdminSubscription> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<AdminSubscription>(`/subscriptions/${id}`, { headers }),
  );
}

export async function updateSubscription(
  id: string,
  input: { status?: 'active' | 'paused'; notes?: string; autoRenew?: boolean },
): Promise<AdminSubscription> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.patch<AdminSubscription>(`/subscriptions/${id}`, input, { headers }),
  );
}

export async function activateSubscription(id: string): Promise<AdminSubscription> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.post<AdminSubscription>(`/subscriptions/${id}/activate`, {}, { headers }),
  );
}

export async function cancelSubscription(id: string, reason?: string): Promise<AdminSubscription> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.post<AdminSubscription>(`/subscriptions/${id}/cancel`, { reason }, { headers }),
  );
}

export async function listExpiring(days = 7): Promise<AdminSubscription[]> {
  const result = await adminAuthApi.withAuth((headers) =>
    apiClient.get<{ items: AdminSubscription[] }>(`/subscriptions/expiring?days=${days}`, {
      headers,
    }),
  );
  return result.items;
}
