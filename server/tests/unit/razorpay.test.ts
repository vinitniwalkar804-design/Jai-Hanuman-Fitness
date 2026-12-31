import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRazorpayOrder,
  fetchRazorpayPayment,
  isRazorpayConfigured,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from '../../src/integrations/razorpay.js';

const env = {
  RAZORPAY_KEY_ID: 'rzp_test_key',
  RAZORPAY_KEY_SECRET: 'test_key_secret',
};

function hmac(secret: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Razorpay configuration and signatures', () => {
  it('requires both a key id and key secret', () => {
    expect(isRazorpayConfigured(env)).toBe(true);
    expect(isRazorpayConfigured({ RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: '' })).toBe(
      false,
    );
    expect(isRazorpayConfigured({ RAZORPAY_KEY_ID: '   ', RAZORPAY_KEY_SECRET: 'secret' })).toBe(
      false,
    );
  });

  it('accepts only the exact order and payment signature', () => {
    const orderId = 'order_test_1';
    const paymentId = 'pay_test_1';
    const signature = hmac(env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`);

    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature,
        keySecret: env.RAZORPAY_KEY_SECRET,
      }),
    ).toBe(true);
    expect(
      verifyRazorpaySignature({
        orderId: 'order_other',
        paymentId,
        signature,
        keySecret: env.RAZORPAY_KEY_SECRET,
      }),
    ).toBe(false);
    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId: 'pay_other',
        signature,
        keySecret: env.RAZORPAY_KEY_SECRET,
      }),
    ).toBe(false);
    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature: signature.slice(0, -1),
        keySecret: env.RAZORPAY_KEY_SECRET,
      }),
    ).toBe(false);
  });

  it('verifies webhook signatures over the exact raw body', () => {
    const secret = 'webhook_secret';
    const rawBody = '{\n  "event": "payment.captured", "amount": 150000\n}\n';
    const signature = hmac(secret, rawBody);

    expect(
      verifyRazorpayWebhookSignature({ body: rawBody, signature, webhookSecret: secret }),
    ).toBe(true);
    expect(
      verifyRazorpayWebhookSignature({
        body: Buffer.from(rawBody),
        signature,
        webhookSecret: secret,
      }),
    ).toBe(true);
    expect(
      verifyRazorpayWebhookSignature({
        body: `${rawBody} `,
        signature,
        webhookSecret: secret,
      }),
    ).toBe(false);
    expect(
      verifyRazorpayWebhookSignature({
        body: rawBody,
        signature: undefined,
        webhookSecret: secret,
      }),
    ).toBe(false);
    expect(verifyRazorpayWebhookSignature({ body: rawBody, signature, webhookSecret: '' })).toBe(
      false,
    );
  });
});

describe('Razorpay API client', () => {
  it('creates an order with basic auth and the server amount', async () => {
    const order = {
      id: 'order_test_1',
      entity: 'order',
      amount: 150_000,
      amount_paid: 0,
      amount_due: 150_000,
      currency: 'INR',
      receipt: 'receipt_1',
      status: 'created',
      attempts: 0,
      notes: { subscriptionId: 'sub_1' },
      created_at: 1_700_000_000,
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(order), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await createRazorpayOrder(env, {
      amountPaise: 150_000,
      currency: 'INR',
      receipt: 'receipt_1',
      notes: { subscriptionId: 'sub_1' },
    });

    expect(result).toEqual(order);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe(
      `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      amount: 150_000,
      currency: 'INR',
      receipt: 'receipt_1',
      notes: { subscriptionId: 'sub_1' },
    });
  });

  it('surfaces provider failures and unconfigured states without calling the network', async () => {
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('provider down', { status: 503 }));
    vi.stubGlobal('fetch', failingFetch);

    await expect(
      createRazorpayOrder(env, {
        amountPaise: 150_000,
        currency: 'INR',
        receipt: 'receipt_1',
      }),
    ).rejects.toThrow('PAYMENT_PROVIDER_ERROR');

    failingFetch.mockClear();
    await expect(
      createRazorpayOrder(
        { RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' },
        { amountPaise: 150_000, currency: 'INR', receipt: 'receipt_1' },
      ),
    ).rejects.toThrow('PAYMENT_NOT_CONFIGURED');
    expect(failingFetch).not.toHaveBeenCalled();
  });

  it('fetches a payment by its encoded provider id', async () => {
    const payment = { id: 'pay_test_1', order_id: 'order_test_1', status: 'captured' };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(payment), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchRazorpayPayment(env, 'pay_test_1')).resolves.toEqual(payment);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.razorpay.com/v1/payments/pay_test_1');
    expect(init?.method).toBe('GET');
    expect(new Headers(init?.headers).get('Authorization')).toContain('Basic ');
  });
});
