import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './apiClient';
import { authApi } from './auth';
import { createOrder, getMyPayments, getPaymentConfig, verifyPayment } from './payments';
import { getMyCurrentSubscription, getMySubscriptions } from './subscriptions';

const authHeaders = { Authorization: 'Bearer test-token' };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('member billing API clients', () => {
  it('sends bearer authentication for subscription and payment history calls', async () => {
    vi.spyOn(authApi, 'withAuth').mockImplementation(async (operation) => operation(authHeaders));
    const get = vi
      .spyOn(apiClient, 'get')
      .mockImplementation(async (path) =>
        path === '/payments/config' ? { enabled: false } : { items: [] },
      );

    await getMySubscriptions();
    await getMyCurrentSubscription();
    await getMyPayments();
    await getPaymentConfig();

    expect(get.mock.calls.map(([path]) => path)).toEqual([
      '/subscriptions/me',
      '/subscriptions/me/current',
      '/payments/me',
      '/payments/config',
    ]);
    for (const [, options] of get.mock.calls) {
      expect(options?.headers).toEqual(authHeaders);
    }
  });

  it('preserves the idempotency key alongside bearer authentication', async () => {
    vi.spyOn(authApi, 'withAuth').mockImplementation(async (operation) => operation(authHeaders));
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ id: 'payment-1' });

    await createOrder('sub-1', 'idem-1');
    await verifyPayment({
      razorpay_order_id: 'order-1',
      razorpay_payment_id: 'pay-1',
      razorpay_signature: 'signature',
    });

    expect(post.mock.calls[0]?.[2]?.headers).toEqual({
      ...authHeaders,
      'Idempotency-Key': 'idem-1',
    });
    expect(post.mock.calls[1]?.[2]?.headers).toEqual(authHeaders);
  });
});
