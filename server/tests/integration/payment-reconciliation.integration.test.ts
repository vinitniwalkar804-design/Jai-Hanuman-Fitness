import crypto from 'node:crypto';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AuditLogModel,
  MemberModel,
  PaymentModel,
  SubscriptionModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { env } from '../../src/config/env.js';
import type * as RazorpayIntegration from '../../src/integrations/razorpay.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

const razorpayMocks = vi.hoisted(() => ({
  createOrder: vi.fn(),
  fetchPayment: vi.fn(),
}));

vi.mock('../../src/integrations/razorpay.js', async (importOriginal) => {
  const actual = await importOriginal<typeof RazorpayIntegration>();
  return {
    ...actual,
    createRazorpayOrder: razorpayMocks.createOrder,
    fetchRazorpayPayment: razorpayMocks.fetchPayment,
  };
});

const app = createApp();
const PASSWORD = 'Password123';
const WEBHOOK_SECRET = 'test_webhook_secret';

let mongo: MongoMemoryServer;
let sequence = 0;
let orderSequence = 0;

beforeAll(async () => {
  mongo = await startTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  clearMockOutbox();
  orderSequence = 0;
  razorpayMocks.createOrder.mockReset();
  razorpayMocks.fetchPayment.mockReset();
  razorpayMocks.fetchPayment.mockResolvedValue(null);
  razorpayMocks.createOrder.mockImplementation(
    async (
      _env: unknown,
      input: { amountPaise: number; currency: string; receipt: string; notes: unknown },
    ) => {
      orderSequence += 1;
      return {
        id: `order_test_${orderSequence}`,
        entity: 'order',
        amount: input.amountPaise,
        amount_paid: 0,
        amount_due: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        status: 'created',
        attempts: 0,
        notes: input.notes,
        created_at: Math.floor(Date.now() / 1000),
      };
    },
  );
});

afterAll(async () => {
  await stopTestDatabase(mongo);
});

function nextEmail(prefix: string): string {
  sequence += 1;
  return `${prefix}.${sequence}@example.com`;
}

function verificationCode(): string {
  const outbox = getMockOutbox();
  const text = outbox[outbox.length - 1]?.message.text ?? '';
  const match = /code is (\d{6,8})/.exec(text);
  if (!match?.[1]) throw new Error('Verification code missing from mock outbox.');
  return match[1];
}

async function createAccount(role: UserRole = 'member') {
  const email = nextEmail(role);
  const registration = await request(app)
    .post('/api/v1/auth/register')
    .send({ fullName: `${role} account`, email, password: PASSWORD });
  expect(registration.status).toBe(201);
  const userId = registration.body.data.user.id as string;

  const verification = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email, code: verificationCode() });
  expect(verification.status).toBe(200);

  if (role !== 'member') {
    await UserModel.updateOne({ email }, { $set: { role } });
  }

  const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(login.status).toBe(200);

  return { email, userId, accessToken: login.body.data.accessToken as string };
}

function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function setupMember() {
  const admin = await createAccount('admin');
  const user = await createAccount('member');

  const branchResponse = await request(app)
    .post('/api/v1/branches')
    .set(auth(admin.accessToken))
    .send({
      name: 'Kothrud',
      addressLine1: '12 Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
    });
  expect(branchResponse.status).toBe(201);
  const branchId = branchResponse.body.data.branch.id as string;

  const suffix = crypto.randomUUID().slice(0, 8);
  const planResponse = await request(app)
    .post('/api/v1/plans')
    .set(auth(admin.accessToken))
    .send({
      name: `Monthly membership ${suffix}`,
      slug: `monthly-membership-${suffix}`,
      description: 'Full gym access for one month with coached induction.',
      durationDays: 30,
      pricePaise: 150_000,
      branchIds: [branchId],
      features: ['Gym floor access'],
    });
  expect(planResponse.status).toBe(201);
  const planId = planResponse.body.data.plan.id as string;

  const memberResponse = await request(app)
    .post('/api/v1/members')
    .set(auth(admin.accessToken))
    .send({ userId: user.userId, branchId });
  expect(memberResponse.status).toBe(201);
  const memberId = memberResponse.body.data.member.id as string;

  return { admin, user, branchId, planId, memberId };
}

async function createSubscription(token: string, planId: string, branchId: string) {
  const response = await request(app)
    .post('/api/v1/subscriptions')
    .set(auth(token))
    .send({ planId, branchId, idempotencyKey: `sub-${crypto.randomUUID()}` });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function createOrder(token: string, subscriptionId: string) {
  const response = await request(app)
    .post('/api/v1/payments/orders')
    .set(auth(token))
    .set('Idempotency-Key', `order-${crypto.randomUUID()}`)
    .send({ subscriptionId });
  expect(response.status).toBe(201);
  return response.body.data.orderId as string;
}

function paymentSignature(orderId: string, paymentId: string) {
  return crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

async function verifyPayment(token: string, orderId: string, paymentId: string) {
  return request(app)
    .post('/api/v1/payments/verify')
    .set(auth(token))
    .send({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: paymentSignature(orderId, paymentId),
    });
}

function webhookSignature(body: string) {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
}

async function sendCapturedWebhook(
  orderId: string,
  paymentId: string,
  amount: number,
  options: { signature?: string } = {},
) {
  const payload = {
    event: 'payment.captured',
    event_id: `evt_${crypto.randomUUID()}`,
    payload: {
      payment: {
        entity: { id: paymentId, order_id: orderId, amount, currency: 'INR', status: 'captured' },
      },
    },
  };
  const body = JSON.stringify(payload);
  return request(app)
    .post('/api/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', options.signature ?? webhookSignature(body))
    .set('X-Razorpay-Event-ID', payload.event_id)
    .send(body);
}

describe('payment reconciliation', () => {
  it('flags a capture that arrives after the subscription was cancelled', async () => {
    const { admin, user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);

    const cancelled = await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/cancel`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Member changed their mind' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');

    const webhook = await sendCapturedWebhook(orderId, 'pay_after_cancel', 150_000);
    expect(webhook.status).toBe(200);

    const payment = await PaymentModel.findOne({ orderId });
    expect(payment?.status).toBe('reconciliation_required');
    expect(payment?.reconciliationReason).toBe('SUBSCRIPTION_CANCELLED');
    expect(payment?.amountPaise).toBe(150_000);
    expect(payment?.paymentId).toBe('pay_after_cancel');
    expect(payment?.capturedAt).toBeInstanceOf(Date);
    expect(payment?.reconciliationAt).toBeInstanceOf(Date);

    // Money is preserved and access is NOT granted.
    expect((await SubscriptionModel.findById(subscriptionId))?.status).toBe('cancelled');
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(0);

    expect(
      await AuditLogModel.countDocuments({ action: 'payment.reconciliation_required' }),
    ).toBeGreaterThanOrEqual(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);
  });

  it('resolves reconciliation when the subscription is active again, and is idempotent', async () => {
    const { admin, user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);

    await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/cancel`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Temporary cancellation' });
    await sendCapturedWebhook(orderId, 'pay_resolvable', 150_000);

    expect((await PaymentModel.findOne({ orderId }))?.status).toBe('reconciliation_required');

    // Simulate an operator re-activating the membership the payment was meant for.
    await SubscriptionModel.updateOne(
      { _id: subscriptionId },
      { $set: { status: 'active', activatedAt: new Date() } },
    );

    const run = await request(app)
      .post('/api/v1/payments/reconciliation/run')
      .set(auth(admin.accessToken));
    expect(run.status).toBe(200);
    expect(run.body.data.resolved).toBe(1);

    const resolved = await PaymentModel.findOne({ orderId });
    expect(resolved?.status).toBe('captured');
    expect(resolved?.reconciliationResolvedAt).toBeInstanceOf(Date);
    expect(resolved?.reconciliationResolution).toBe('SUBSCRIPTION_ACTIVE');

    const secondRun = await request(app)
      .post('/api/v1/payments/reconciliation/run')
      .set(auth(admin.accessToken));
    expect(secondRun.status).toBe(200);
    expect(secondRun.body.data.resolved).toBe(0);
    expect(secondRun.body.data.flagged).toBe(0);
    expect((await PaymentModel.findOne({ orderId }))?.status).toBe('captured');
  });

  it('does not flag a membership that was paid for and later cancelled', async () => {
    const { admin, user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);

    const verified = await verifyPayment(user.accessToken, orderId, 'pay_legit');
    expect(verified.status).toBe(200);
    expect(verified.body.data.status).toBe('captured');

    await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/cancel`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Member left the gym' });

    const run = await request(app)
      .post('/api/v1/payments/reconciliation/run')
      .set(auth(admin.accessToken));
    expect(run.status).toBe(200);
    expect(run.body.data.flagged).toBe(0);

    const payment = await PaymentModel.findOne({ orderId });
    expect(payment?.status).toBe('captured');
    expect(payment?.reconciliationReason).toBeUndefined();
  });

  it('flags captured payments that were never applied during a reconciliation run', async () => {
    const { admin, user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const member = await MemberModel.findOne({ user: user.userId });

    // A captured payment that was never added to the subscription's paymentIds.
    await PaymentModel.create({
      subscription: subscriptionId,
      member: member?._id,
      branch: branchId,
      provider: 'razorpay',
      orderId: 'order_orphan',
      paymentId: 'pay_orphan',
      status: 'captured',
      amountPaise: 150_000,
      currency: 'INR',
      createdBy: user.userId,
      capturedAt: new Date(),
    });
    await SubscriptionModel.updateOne({ _id: subscriptionId }, { $set: { status: 'cancelled' } });

    const run = await request(app)
      .post('/api/v1/payments/reconciliation/run')
      .set(auth(admin.accessToken));
    expect(run.status).toBe(200);
    expect(run.body.data.flagged).toBe(1);

    const orphan = await PaymentModel.findOne({ orderId: 'order_orphan' });
    expect(orphan?.status).toBe('reconciliation_required');
    expect(orphan?.reconciliationReason).toBe('SUBSCRIPTION_CANCELLED');
  });

  it('exposes the reconciliation report to admins only', async () => {
    const { admin, user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);
    await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/cancel`)
      .set(auth(admin.accessToken))
      .send({ reason: 'x' });
    await sendCapturedWebhook(orderId, 'pay_report', 150_000);

    const forbidden = await request(app)
      .get('/api/v1/payments/reconciliation')
      .set(auth(user.accessToken));
    expect(forbidden.status).toBe(403);

    const report = await request(app)
      .get('/api/v1/payments/reconciliation')
      .set(auth(admin.accessToken));
    expect(report.status).toBe(200);
    expect(report.body.data.summary.flagged).toBeGreaterThanOrEqual(1);
    expect(report.body.data.flagged[0].status).toBe('reconciliation_required');
    // No provider secrets in the report.
    expect(report.body.data.flagged[0].signature).toBeUndefined();
    expect(report.body.data.flagged[0].notes).toBeUndefined();
    expect(report.body.data.flagged[0].idempotencyKey).toBeUndefined();
  });

  it('restricts running reconciliation to admins', async () => {
    const { user } = await setupMember();
    const forbidden = await request(app)
      .post('/api/v1/payments/reconciliation/run')
      .set(auth(user.accessToken));
    expect(forbidden.status).toBe(403);
  });

  it('records invalid webhook signatures with a valid audit record', async () => {
    const { user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);

    const rejected = await sendCapturedWebhook(orderId, 'pay_bad_sig', 150_000, {
      signature: 'not-a-valid-signature',
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');

    const audits = await AuditLogModel.find({
      action: 'payment.webhook_received',
      entityType: 'payment_webhook',
    });
    expect(audits.length).toBeGreaterThanOrEqual(1);
    expect(audits[0]?.metadata).toMatchObject({ valid: false });

    // The rejected delivery must not have mutated the payment.
    expect((await PaymentModel.findOne({ orderId }))?.status).toBe('created');
  });

  it('rejects oversized webhook bodies with 413', async () => {
    const oversized = 'x'.repeat(1_000_100);
    const response = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'irrelevant')
      .send(oversized);
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('records payment status history and never exposes secrets on read', async () => {
    const { user, planId, branchId } = await setupMember();
    const subscriptionId = await createSubscription(user.accessToken, planId, branchId);
    const orderId = await createOrder(user.accessToken, subscriptionId);
    const verified = await verifyPayment(user.accessToken, orderId, 'pay_history');
    expect(verified.status).toBe(200);

    const history = verified.body.data.statusHistory as Array<{ status: string; via?: string }>;
    expect(Array.isArray(history)).toBe(true);
    expect(history.some((event) => event.status === 'captured')).toBe(true);

    const mine = await request(app).get('/api/v1/payments/me').set(auth(user.accessToken));
    expect(mine.status).toBe(200);
    const item = mine.body.data.items[0];
    expect(item.signature).toBeUndefined();
    expect(item.notes).toBeUndefined();
    expect(item.idempotencyKey).toBeUndefined();
    expect(
      item.statusHistory.some((event: { status: string }) => event.status === 'captured'),
    ).toBe(true);
  });
});
