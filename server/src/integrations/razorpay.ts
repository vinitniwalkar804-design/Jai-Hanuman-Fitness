import crypto from 'node:crypto';

export type RazorpayOrder = {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt?: string;
  status: string;
  attempts: number;
  notes?: Record<string, unknown>;
  created_at: number;
};

export type CreateOrderInput = {
  amountPaise: number;
  currency: 'INR';
  receipt: string;
  notes?: Record<string, unknown>;
};

function getBaseUrl() {
  return 'https://api.razorpay.com/v1';
}

function basicAuth(keyId: string, keySecret: string) {
  const token = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  return `Basic ${token}`;
}

function timingSafeEqual(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  try {
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function isRazorpayConfigured(env: {
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
}) {
  return env.RAZORPAY_KEY_ID.trim().length > 0 && env.RAZORPAY_KEY_SECRET.trim().length > 0;
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}) {
  const payload = `${params.orderId}|${params.paymentId}`;
  const expected = crypto.createHmac('sha256', params.keySecret).update(payload).digest('hex');
  return timingSafeEqual(expected, params.signature);
}

export function verifyRazorpayWebhookSignature(params: {
  body: string | Buffer;
  signature: string | undefined | null;
  webhookSecret: string;
}) {
  if (!params.signature || params.webhookSecret.length === 0) return false;
  const body = Buffer.isBuffer(params.body) ? params.body.toString('utf8') : params.body;
  const expected = crypto.createHmac('sha256', params.webhookSecret).update(body).digest('hex');
  return timingSafeEqual(expected, params.signature);
}

export async function createRazorpayOrder(
  env: { RAZORPAY_KEY_ID: string; RAZORPAY_KEY_SECRET: string },
  input: CreateOrderInput,
): Promise<RazorpayOrder> {
  if (!isRazorpayConfigured(env)) {
    throw new Error('PAYMENT_NOT_CONFIGURED');
  }
  const res = await fetch(`${getBaseUrl()}/orders`, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      notes: input.notes ?? {},
    }),
  });
  if (!res.ok) {
    throw new Error('PAYMENT_PROVIDER_ERROR');
  }
  const data = (await res.json()) as RazorpayOrder;
  return data;
}

export async function fetchRazorpayPayment(
  env: { RAZORPAY_KEY_ID: string; RAZORPAY_KEY_SECRET: string },
  paymentId: string,
): Promise<unknown> {
  if (!isRazorpayConfigured(env)) {
    throw new Error('PAYMENT_NOT_CONFIGURED');
  }
  const res = await fetch(`${getBaseUrl()}/payments/${encodeURIComponent(paymentId)}`, {
    method: 'GET',
    headers: {
      Authorization: basicAuth(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET),
    },
  });
  if (!res.ok) {
    throw new Error('PAYMENT_PROVIDER_ERROR');
  }
  return res.json();
}
