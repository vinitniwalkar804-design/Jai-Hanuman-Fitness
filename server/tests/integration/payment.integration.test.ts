import crypto from 'node:crypto';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AuditLogModel,
  BranchModel,
  MemberModel,
  MembershipPlanModel,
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
    .send({
      fullName: `${role} account`,
      email,
      password: PASSWORD,
    });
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

  return {
    email,
    userId,
    accessToken: login.body.data.accessToken as string,
  };
}

function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function createBranch(token: string, name = 'Kothrud') {
  const response = await request(app).post('/api/v1/branches').set(auth(token)).send({
    name,
    addressLine1: '12 Main Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
  });
  expect(response.status).toBe(201);
  return response.body.data.branch.id as string;
}

async function createPlan(
  token: string,
  branchId: string,
  overrides: Record<string, unknown> = {},
) {
  const suffix = crypto.randomUUID().slice(0, 8);
  const response = await request(app)
    .post('/api/v1/plans')
    .set(auth(token))
    .send({
      name: `Monthly membership ${suffix}`,
      slug: `monthly-membership-${suffix}`,
      description: 'Full gym access for one month with coached induction.',
      durationDays: 30,
      pricePaise: 150_000,
      branchIds: [branchId],
      features: ['Gym floor access'],
      ...overrides,
    });
  expect(response.status).toBe(201);
  return response.body.data.plan.id as string;
}

async function setupMember(overrides: Record<string, unknown> = {}) {
  const admin = await createAccount('admin');
  const user = await createAccount('member');
  const branchId = await createBranch(admin.accessToken);
  const planId = await createPlan(admin.accessToken, branchId);

  const memberResponse = await request(app)
    .post('/api/v1/members')
    .set(auth(admin.accessToken))
    .send({ userId: user.userId, branchId, ...overrides });
  expect(memberResponse.status).toBe(201);
  const memberId = memberResponse.body.data.member.id as string;

  return { admin, user, branchId, planId, memberId };
}

async function createSubscription(
  token: string,
  planId: string,
  branchId: string,
  idempotencyKey = `sub-${crypto.randomUUID()}`,
) {
  const response = await request(app)
    .post('/api/v1/subscriptions')
    .set(auth(token))
    .send({ planId, branchId, idempotencyKey });
  return response;
}

async function createOrder(token: string, subscriptionId: string, idempotencyKey: string) {
  return request(app)
    .post('/api/v1/payments/orders')
    .set(auth(token))
    .set('Idempotency-Key', idempotencyKey)
    .send({ subscriptionId });
}

function paymentSignature(orderId: string, paymentId: string) {
  return crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function webhookSignature(body: string) {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
}

async function sendWebhook(
  payload: unknown,
  options: { eventId?: string; signature?: string } = {},
) {
  const body = JSON.stringify(payload);
  return request(app)
    .post('/api/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', options.signature ?? webhookSignature(body))
    .set(
      'X-Razorpay-Event-Id',
      options.eventId ?? (payload as { event_id?: string }).event_id ?? 'evt_default',
    )
    .send(body);
}

function capturedWebhook(
  orderId: string,
  paymentId: string,
  amount: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    event: 'payment.captured',
    event_id: `evt_${crypto.randomUUID()}`,
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount,
          currency: 'INR',
          status: 'captured',
          ...overrides,
        },
      },
    },
  };
}

function failedWebhook(
  orderId: string,
  paymentId: string,
  amount: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    event: 'payment.failed',
    event_id: `evt_${crypto.randomUUID()}`,
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount,
          currency: 'INR',
          status: 'failed',
          error_code: 'BAD_REQUEST_ERROR',
          error_description: 'Payment attempt failed',
          ...overrides,
        },
      },
    },
  };
}

describe('subscriptions and payments', () => {
  it('activates a membership only after a valid server-verified payment', async () => {
    const { user, planId, branchId } = await setupMember();

    const created = await createSubscription(user.accessToken, planId, branchId);
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('pending_payment');
    expect(created.body.data.finalAmountPaise).toBe(150_000);

    const order = await createOrder(
      user.accessToken,
      created.body.data.id as string,
      'order-key-0001',
    );
    expect(order.status).toBe(201);
    expect(order.body.data).toMatchObject({
      status: 'created',
      amountPaise: 150_000,
      currency: 'INR',
      orderId: 'order_test_1',
    });
    expect(order.body.data.signature).toBeUndefined();
    expect(order.body.data.notes).toBeUndefined();
    expect(order.body.data.idempotencyKey).toBeUndefined();

    const paymentId = 'pay_test_0001';
    const invalid = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: order.body.data.orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: 'bad-signature',
      });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('PAYMENT_SIGNATURE_INVALID');
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('created');
    expect((await SubscriptionModel.findById(created.body.data.id))?.status).toBe(
      'pending_payment',
    );

    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature('order_test_1', paymentId),
      });
    expect(verified.status).toBe(200);
    expect(verified.body.data.status).toBe('captured');

    const current = await request(app)
      .get('/api/v1/subscriptions/me/current')
      .set(auth(user.accessToken));
    expect(current.status).toBe(200);
    expect(current.body.data.status).toBe('active');
    expect(current.body.data.paymentIds).toContain(verified.body.data.id);

    const replay = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature('order_test_1', paymentId),
      });
    expect(replay.status).toBe(200);
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);
  });

  it('scopes order idempotency to the authenticated member', async () => {
    const first = await setupMember();
    const secondAdmin = await createAccount('admin');
    const secondUser = await createAccount('member');
    const secondBranch = await createBranch(secondAdmin.accessToken, 'Baner');
    const secondPlan = await createPlan(secondAdmin.accessToken, secondBranch);
    const secondMember = await request(app)
      .post('/api/v1/members')
      .set(auth(secondAdmin.accessToken))
      .send({ userId: secondUser.userId, branchId: secondBranch });
    expect(secondMember.status).toBe(201);

    const firstSub = await createSubscription(first.user.accessToken, first.planId, first.branchId);
    const secondSub = await createSubscription(secondUser.accessToken, secondPlan, secondBranch);

    const firstOrder = await createOrder(
      first.user.accessToken,
      firstSub.body.data.id as string,
      'shared-key-0001',
    );
    expect(firstOrder.status).toBe(201);

    const secondOrder = await createOrder(
      secondUser.accessToken,
      secondSub.body.data.id as string,
      'shared-key-0001',
    );
    expect(secondOrder.status).toBe(201);
    expect(secondOrder.body.data.id).not.toBe(firstOrder.body.data.id);
    expect(secondOrder.body.data.orderId).not.toBe(firstOrder.body.data.orderId);
    expect(secondOrder.body.data.memberId).toBe(secondMember.body.data.member.id);

    const replay = await createOrder(
      first.user.accessToken,
      firstSub.body.data.id as string,
      'shared-key-0001',
    );
    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(firstOrder.body.data.id);
    expect(razorpayMocks.createOrder).toHaveBeenCalledTimes(2);
  });

  it('prevents cross-member access to subscriptions and payments', async () => {
    const first = await setupMember();
    const secondAdmin = await createAccount('admin');
    const secondUser = await createAccount('member');
    const secondBranch = await createBranch(secondAdmin.accessToken, 'Baner');
    const secondPlan = await createPlan(secondAdmin.accessToken, secondBranch);
    const secondMember = await request(app)
      .post('/api/v1/members')
      .set(auth(secondAdmin.accessToken))
      .send({ userId: secondUser.userId, branchId: secondBranch });

    const firstSub = await createSubscription(first.user.accessToken, first.planId, first.branchId);
    const secondSub = await createSubscription(secondUser.accessToken, secondPlan, secondBranch);

    const forbiddenOrder = await createOrder(
      secondUser.accessToken,
      firstSub.body.data.id as string,
      'cross-key-0001',
    );
    expect(forbiddenOrder.status).toBe(403);
    expect(forbiddenOrder.body.error.code).toBe('FORBIDDEN');

    const firstOrder = await createOrder(
      first.user.accessToken,
      firstSub.body.data.id as string,
      'cross-key-0002',
    );
    expect(firstOrder.status).toBe(201);

    const forbiddenVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(secondUser.accessToken))
      .send({
        razorpay_order_id: firstOrder.body.data.orderId,
        razorpay_payment_id: 'pay_cross_0001',
        razorpay_signature: paymentSignature(firstOrder.body.data.orderId, 'pay_cross_0001'),
      });
    expect(forbiddenVerify.status).toBe(403);

    const hiddenPayment = await request(app)
      .get(`/api/v1/payments/${firstOrder.body.data.id}`)
      .set(auth(secondUser.accessToken));
    expect(hiddenPayment.status).toBe(404);
    expect(secondSub.status).toBe(201);
    expect(secondMember.status).toBe(201);
  });

  it('processes valid captured webhooks once and rejects mismatched or invalid events', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const order = await createOrder(
      user.accessToken,
      created.body.data.id as string,
      'webhook-key-0001',
    );
    expect(order.status).toBe(201);

    const webhook = capturedWebhook('order_test_1', 'pay_webhook_0001', 150_000);

    const invalid = await sendWebhook(webhook, { signature: 'invalid' });
    expect(invalid.status).toBe(400);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('created');

    const wrongAmount = await sendWebhook(capturedWebhook('order_test_1', 'pay_webhook_0001', 1));
    expect(wrongAmount.status).toBe(400);
    expect(wrongAmount.body.error.code).toBe('INVALID_WEBHOOK');
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('created');

    const unknownEvent = await sendWebhook({
      event: 'payment.authorized',
      event_id: `evt_${crypto.randomUUID()}`,
      payload: {
        payment: {
          entity: {
            id: 'pay_webhook_0001',
            order_id: 'order_test_1',
            amount: 150_000,
            currency: 'INR',
            status: 'authorized',
          },
        },
      },
    });
    expect(unknownEvent.status).toBe(200);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('created');

    const captured = await sendWebhook(webhook);
    expect(captured.status).toBe(200);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('captured');
    expect((await SubscriptionModel.findById(created.body.data.id))?.status).toBe('active');

    const duplicate = await sendWebhook(webhook);
    expect(duplicate.status).toBe(200);
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);

    const alteredHeaderReplay = await sendWebhook(webhook, { eventId: 'evt_forged_header' });
    expect(alteredHeaderReplay.status).toBe(200);
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);

    const forgedHeaderOnDistinctSignedEvent = await sendWebhook(
      capturedWebhook('order_test_1', 'pay_webhook_0001', 150_000),
      { eventId: webhook.event_id },
    );
    expect(forgedHeaderOnDistinctSignedEvent.status).toBe(200);
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);
  });

  it('rejects purchases for inactive plans, branches and members', async () => {
    const { admin, user, planId, branchId, memberId } = await setupMember();

    await request(app)
      .patch(`/api/v1/plans/${planId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    const inactivePlan = await createSubscription(user.accessToken, planId, branchId);
    expect(inactivePlan.status).toBe(400);
    expect(inactivePlan.body.error.code).toBe('PLAN_NOT_AVAILABLE');

    await request(app)
      .patch(`/api/v1/plans/${planId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: true });
    await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'suspended' });
    const suspendedMember = await createSubscription(user.accessToken, planId, branchId);
    expect(suspendedMember.status).toBe(403);
    expect(suspendedMember.body.error.code).toBe('MEMBER_NOT_ACTIVE');

    await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'active' });
    await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    const inactiveBranch = await createSubscription(user.accessToken, planId, branchId);
    expect(inactiveBranch.status).toBe(400);
    expect(inactiveBranch.body.error.code).toBe('BRANCH_NOT_AVAILABLE');
    expect(await SubscriptionModel.countDocuments()).toBe(0);
  });

  it('enforces admin lifecycle transitions without bypassing one-active-member rules', async () => {
    const { admin, user, planId, branchId } = await setupMember();

    const created = await createSubscription(user.accessToken, planId, branchId);
    const subscriptionId = created.body.data.id as string;

    const bypass = await request(app)
      .patch(`/api/v1/subscriptions/${subscriptionId}`)
      .set(auth(admin.accessToken))
      .send({ status: 'active' });
    expect(bypass.status).toBe(400);
    expect(bypass.body.error.code).toBe('STATUS_CHANGE_NOT_ALLOWED');

    const activated = await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/activate`)
      .set(auth(admin.accessToken));
    expect(activated.status).toBe(200);
    expect(activated.body.data.status).toBe('active');

    const paused = await request(app)
      .patch(`/api/v1/subscriptions/${subscriptionId}`)
      .set(auth(admin.accessToken))
      .send({ status: 'paused' });
    expect(paused.status).toBe(200);
    expect(paused.body.data.status).toBe('paused');

    const resumed = await request(app)
      .patch(`/api/v1/subscriptions/${subscriptionId}`)
      .set(auth(admin.accessToken))
      .send({ status: 'active' });
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.status).toBe('active');

    const cancelled = await request(app)
      .post(`/api/v1/subscriptions/${subscriptionId}/cancel`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Admin correction' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');

    const expired = await SubscriptionModel.create({
      member: resumed.body.data.memberId,
      plan: planId,
      branch: branchId,
      status: 'expired',
      startDate: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
      endDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      planName: 'Monthly membership',
      planSlug: 'monthly-membership',
      durationDays: 30,
      pricePaise: 150_000,
      finalAmountPaise: 150_000,
      createdBy: user.userId,
    });
    const notActivatable = await request(app)
      .post(`/api/v1/subscriptions/${expired._id}/activate`)
      .set(auth(admin.accessToken));
    expect(notActivatable.status).toBe(400);
    expect(notActivatable.body.error.code).toBe('SUBSCRIPTION_NOT_ACTIVATABLE');

    const renewed = await request(app)
      .post(`/api/v1/subscriptions/${expired._id}/renew`)
      .set(auth(user.accessToken))
      .send({ idempotencyKey: 'renew-key-0001' });
    expect(renewed.status).toBe(201);
    expect(renewed.body.data.status).toBe('pending_payment');

    const renewedAgain = await request(app)
      .post(`/api/v1/subscriptions/${expired._id}/renew`)
      .set(auth(user.accessToken))
      .send({ idempotencyKey: 'renew-key-0001' });
    expect(renewedAgain.status).toBe(201);
    expect(renewedAgain.body.data.id).toBe(renewed.body.data.id);
  });

  it('refuses to start payment when Razorpay is not configured', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);

    const originalKeyId = env.RAZORPAY_KEY_ID;
    env.RAZORPAY_KEY_ID = '';
    try {
      const config = await request(app).get('/api/v1/payments/config').set(auth(user.accessToken));
      expect(config.status).toBe(200);
      expect(config.body.data.enabled).toBe(false);

      const order = await createOrder(
        user.accessToken,
        created.body.data.id as string,
        'missing-config-key',
      );
      expect(order.status).toBe(503);
      expect(order.body.error.code).toBe('PAYMENT_NOT_CONFIGURED');
      expect(await PaymentModel.countDocuments()).toBe(0);
    } finally {
      env.RAZORPAY_KEY_ID = originalKeyId;
    }
  });

  it('lazily expires stale memberships and clears the current subscription', async () => {
    const { user, planId, branchId } = await setupMember();

    const stale = await SubscriptionModel.create({
      member: (await MemberModel.findOne({ user: user.userId }))?._id,
      plan: planId,
      branch: branchId,
      status: 'active',
      startDate: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
      endDate: new Date(Date.now() - 1000),
      planName: 'Monthly membership',
      planSlug: 'monthly-membership',
      durationDays: 30,
      pricePaise: 150_000,
      finalAmountPaise: 150_000,
      createdBy: user.userId,
    });
    expect(stale.status).toBe('active');

    const current = await request(app)
      .get('/api/v1/subscriptions/me/current')
      .set(auth(user.accessToken));
    expect(current.status).toBe(200);
    expect(current.body.data).toBeNull();

    const refreshed = await SubscriptionModel.findById(stale._id);
    expect(refreshed?.status).toBe('expired');
    expect(refreshed?.expiredAt).toBeInstanceOf(Date);
  });

  it('does not allow duplicate open orders for the same subscription', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const subscriptionId = created.body.data.id as string;

    const results = await Promise.all([
      createOrder(user.accessToken, subscriptionId, 'concurrent-key-1'),
      createOrder(user.accessToken, subscriptionId, 'concurrent-key-2'),
    ]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses[0]).toBe(201);
    expect([409, 500]).toContain(statuses[1]);
    expect(await PaymentModel.countDocuments({ subscription: subscriptionId })).toBe(1);

    const open = await PaymentModel.findOne({ subscription: subscriptionId });
    expect(open?.status).toBe('created');
    expect(open?.branch?.toString()).toBe(branchId);
    expect(open?.member?.toString()).toBe(
      (await MemberModel.findOne({ user: user.userId }))?._id.toString(),
    );
    expect(open?.amountPaise).toBe((await MembershipPlanModel.findById(planId))?.pricePaise);
    expect(await BranchModel.countDocuments()).toBe(1);
  });

  it('rejects malformed provider orders without storing a payment', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const subscriptionId = created.body.data.id as string;

    razorpayMocks.createOrder.mockResolvedValueOnce({
      id: 'order_wrong_amount',
      entity: 'order',
      amount: 1,
      amount_paid: 0,
      amount_due: 1,
      currency: 'INR',
      status: 'created',
      attempts: 0,
      created_at: Math.floor(Date.now() / 1000),
    });
    const wrongAmount = await createOrder(user.accessToken, subscriptionId, 'malformed-key-1');
    expect(wrongAmount.status).toBe(502);
    expect(wrongAmount.body.error.code).toBe('PAYMENT_PROVIDER_ERROR');
    expect(await PaymentModel.countDocuments()).toBe(0);

    razorpayMocks.createOrder.mockResolvedValueOnce({
      id: '',
      entity: 'order',
      amount: created.body.data.finalAmountPaise,
      amount_paid: 0,
      amount_due: created.body.data.finalAmountPaise,
      currency: 'INR',
      status: 'created',
      attempts: 0,
      created_at: Math.floor(Date.now() / 1000),
    });
    const missingId = await createOrder(user.accessToken, subscriptionId, 'malformed-key-2');
    expect(missingId.status).toBe(502);
    expect(missingId.body.error.code).toBe('PAYMENT_PROVIDER_ERROR');
    expect(await PaymentModel.countDocuments()).toBe(0);
  });

  it('does not replay an idempotency key for a different subscription', async () => {
    const { user, planId, branchId } = await setupMember();
    const first = await createSubscription(user.accessToken, planId, branchId);
    const firstId = first.body.data.id as string;
    const key = 'subscription-bound-key';

    const firstOrder = await createOrder(user.accessToken, firstId, key);
    expect(firstOrder.status).toBe(201);

    await SubscriptionModel.updateOne({ _id: firstId }, { $set: { status: 'cancelled' } });
    const second = await createSubscription(user.accessToken, planId, branchId);
    expect(second.status).toBe(201);
    const secondId = second.body.data.id as string;

    const replay = await createOrder(user.accessToken, secondId, key);
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('PAYMENT_IDEMPOTENT_REPLAY');
    expect(replay.body.data).toBeUndefined();
    expect(await PaymentModel.countDocuments({ subscription: secondId })).toBe(0);
  });

  it('allows a valid verification retry after a failed payment attempt', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const subscriptionId = created.body.data.id as string;
    const order = await createOrder(user.accessToken, subscriptionId, 'failed-retry-key');
    expect(order.status).toBe(201);

    const failed = await sendWebhook(failedWebhook('order_test_1', 'pay_failed_attempt', 150_000));
    expect(failed.status).toBe(200);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('failed');

    const paymentId = 'pay_retry_success';
    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: paymentId,
        razorpay_signature: paymentSignature('order_test_1', paymentId),
      });
    expect(verified.status).toBe(200);
    expect(verified.body.data.status).toBe('captured');
    expect(verified.body.data.errorCode).toBeUndefined();
    expect(verified.body.data.failedAt).toBeUndefined();
    expect((await SubscriptionModel.findById(subscriptionId))?.status).toBe('active');
  });

  it('promotes a failed payment when a captured webhook arrives later', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const subscriptionId = created.body.data.id as string;
    const order = await createOrder(user.accessToken, subscriptionId, 'webhook-retry-key');
    expect(order.status).toBe(201);

    const failed = await sendWebhook(failedWebhook('order_test_1', 'pay_failed_attempt', 150_000));
    expect(failed.status).toBe(200);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('failed');

    const captured = await sendWebhook(
      capturedWebhook('order_test_1', 'pay_retry_success', 150_000),
    );
    expect(captured.status).toBe(200);
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('captured');
    expect((await SubscriptionModel.findById(subscriptionId))?.status).toBe('active');
    expect(await PaymentModel.countDocuments({ status: 'captured' })).toBe(1);
  });

  it('rejects captured webhooks without a payment id or matching order association', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const order = await createOrder(user.accessToken, created.body.data.id as string, 'assoc-key');
    expect(order.status).toBe(201);

    const missingPaymentId = capturedWebhook('order_test_1', 'pay_missing_id', 150_000);
    delete (missingPaymentId.payload.payment.entity as { id?: string }).id;

    const missing = await sendWebhook(missingPaymentId);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('INVALID_WEBHOOK');

    const withWrongOrder = capturedWebhook('order_test_1', 'pay_wrong_order', 150_000);
    const mismatched = {
      ...withWrongOrder,
      payload: {
        ...withWrongOrder.payload,
        order: {
          entity: {
            id: 'order_somewhere_else',
            amount: 150_000,
            currency: 'INR',
            status: 'paid',
          },
        },
      },
    };
    const mismatch = await sendWebhook(mismatched);
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe('INVALID_WEBHOOK');
    expect((await PaymentModel.findOne({ orderId: 'order_test_1' }))?.status).toBe('created');
    expect((await SubscriptionModel.findById(created.body.data.id))?.status).toBe(
      'pending_payment',
    );
  });

  it('rejects a different payment id on an already captured order', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const order = await createOrder(user.accessToken, created.body.data.id as string, 'replay-key');
    expect(order.status).toBe(201);

    const originalPaymentId = 'pay_original';
    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: originalPaymentId,
        razorpay_signature: paymentSignature('order_test_1', originalPaymentId),
      });
    expect(verified.status).toBe(200);

    const differentPaymentId = 'pay_different';
    const replay = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(user.accessToken))
      .send({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: differentPaymentId,
        razorpay_signature: paymentSignature('order_test_1', differentPaymentId),
      });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('PAYMENT_MISMATCH');

    const payment = await PaymentModel.findOne({ orderId: 'order_test_1' });
    expect(payment?.status).toBe('captured');
    expect(payment?.paymentId).toBe(originalPaymentId);
  });

  it('handles concurrent verification idempotently', async () => {
    const { user, planId, branchId } = await setupMember();
    const created = await createSubscription(user.accessToken, planId, branchId);
    const order = await createOrder(user.accessToken, created.body.data.id as string, 'race-key');
    expect(order.status).toBe(201);

    const paymentId = 'pay_concurrent';
    const verify = () =>
      request(app)
        .post('/api/v1/payments/verify')
        .set(auth(user.accessToken))
        .send({
          razorpay_order_id: 'order_test_1',
          razorpay_payment_id: paymentId,
          razorpay_signature: paymentSignature('order_test_1', paymentId),
        });

    const results = await Promise.all([verify(), verify()]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    expect(new Set(results.map((result) => result.body.data.id)).size).toBe(1);
    expect(await SubscriptionModel.countDocuments({ status: 'active' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'payment.verified' })).toBe(1);
  });

  it('restricts payment administration to admins', async () => {
    const { user } = await setupMember();

    const memberList = await request(app).get('/api/v1/payments').set(auth(user.accessToken));
    expect(memberList.status).toBe(403);

    const admin = await createAccount('admin');
    const adminList = await request(app).get('/api/v1/payments').set(auth(admin.accessToken));
    expect(adminList.status).toBe(200);
  });
});
