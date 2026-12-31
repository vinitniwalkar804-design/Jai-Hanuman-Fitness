import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  MembershipPlanModel,
  NotificationModel,
  SubscriptionModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { notifyUsers } from '../../src/services/notification.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

const app = createApp();
const PASSWORD = 'Password123';

let mongo: MongoMemoryServer;
let sequence = 0;

beforeAll(async () => {
  mongo = await startTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  clearMockOutbox();
});

afterAll(async () => {
  await stopTestDatabase(mongo);
});

function nextEmail(prefix: string): string {
  sequence += 1;
  return `${prefix}.chat.${sequence}@example.com`;
}

function verificationCode(): string {
  const text = getMockOutbox().at(-1)?.message.text ?? '';
  const match = /code is (\d{6,8})/.exec(text);
  if (!match?.[1]) {
    throw new Error('Verification code missing from mock outbox.');
  }
  return match[1];
}

function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function createAccount(role: UserRole) {
  const email = nextEmail(role);
  const registration = await request(app)
    .post('/api/v1/auth/register')
    .send({
      fullName: `${role} chat account`,
      email,
      password: PASSWORD,
    });
  expect(registration.status).toBe(201);
  const userId = registration.body.data.user.id as string;

  const verification = await request(app).post('/api/v1/auth/verify-email').send({
    email,
    code: verificationCode(),
  });
  expect(verification.status).toBe(200);

  if (role !== 'member') {
    await UserModel.updateOne({ email }, { $set: { role } });
  }

  const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(login.status).toBe(200);

  return { email, userId, accessToken: login.body.data.accessToken as string };
}

async function createBranch(adminToken: string): Promise<string> {
  const response = await request(app)
    .post('/api/v1/branches')
    .set(auth(adminToken))
    .send({
      name: `Chat Branch ${sequence}`,
      addressLine1: '12 Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
    });
  expect(response.status).toBe(201);
  return response.body.data.branch.id as string;
}

async function createMember(admin: { accessToken: string; userId: string }, branchId: string) {
  const account = await createAccount('member');
  const response = await request(app)
    .post('/api/v1/members')
    .set(auth(admin.accessToken))
    .send({ userId: account.userId, branchId });
  expect(response.status).toBe(201);
  const memberId = response.body.data.member.id as string;

  const plan = await MembershipPlanModel.create({
    name: `Chat Plan ${sequence}`,
    slug: `chat-plan-${sequence}`,
    description: 'Membership plan for chat tests.',
    durationDays: 30,
    pricePaise: 200_000,
    branchIds: [branchId],
  });
  await SubscriptionModel.create({
    member: memberId,
    plan: plan._id,
    branch: branchId,
    status: 'active',
    startDate: new Date(Date.now() - 86_400_000),
    endDate: new Date(Date.now() + 30 * 86_400_000),
    planName: plan.name,
    planSlug: plan.slug,
    durationDays: 30,
    pricePaise: 200_000,
    finalAmountPaise: 200_000,
    createdBy: admin.userId,
  });

  return { ...account, memberId };
}

async function createTrainer(adminToken: string, branchId: string) {
  const account = await createAccount('trainer');
  const response = await request(app)
    .post('/api/v1/trainers')
    .set(auth(adminToken))
    .send({
      userId: account.userId,
      branches: [branchId],
      specializations: ['Strength training'],
    });
  expect(response.status).toBe(201);
  return { ...account, trainerId: response.body.data.trainer.id as string };
}

async function createFixture() {
  const admin = await createAccount('admin');
  const branchId = await createBranch(admin.accessToken);
  const member = await createMember(admin, branchId);
  const trainer = await createTrainer(admin.accessToken, branchId);
  const assignment = await request(app)
    .post('/api/v1/training/assignments')
    .set(auth(admin.accessToken))
    .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
  expect(assignment.status).toBe(201);

  return { admin, member, trainer, assignmentId: assignment.body.data.assignment.id as string };
}

describe('member trainer chat', () => {
  it('creates one conversation for an active assignment and rejects admin access', async () => {
    const { admin, member, trainer } = await createFixture();

    const first = await request(app)
      .post('/api/v1/chat/conversations')
      .set(auth(member.accessToken))
      .send({ trainerId: trainer.trainerId });
    expect(first.status).toBe(201);
    expect(first.body.data.conversation.status).toBe('active');

    const second = await request(app)
      .post('/api/v1/chat/conversations')
      .set(auth(member.accessToken))
      .send({ trainerId: trainer.trainerId });
    expect(second.status).toBe(201);
    expect(second.body.data.conversation.id).toBe(first.body.data.conversation.id);

    const list = await request(app).get('/api/v1/chat/conversations').set(auth(member.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);

    const denied = await request(app)
      .get('/api/v1/chat/conversations')
      .set(auth(admin.accessToken));
    expect(denied.status).toBe(403);
  });

  it('persists messages idempotently, notifies the recipient, and handles read receipts', async () => {
    const { member, trainer } = await createFixture();
    const conversation = await request(app)
      .post('/api/v1/chat/conversations')
      .set(auth(member.accessToken))
      .send({ trainerId: trainer.trainerId });
    const conversationId = conversation.body.data.conversation.id as string;

    const first = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(member.accessToken))
      .send({ body: 'Hello coach', clientMessageId: 'client-1' });
    expect(first.status).toBe(201);

    const duplicate = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(member.accessToken))
      .send({ body: 'Hello coach', clientMessageId: 'client-1' });
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.data.message.id).toBe(first.body.data.message.id);

    const messages = await request(app)
      .get(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(trainer.accessToken));
    expect(messages.status).toBe(200);
    expect(messages.body.data.items).toHaveLength(1);
    expect(messages.body.data.items[0].body).toBe('Hello coach');
    expect(messages.body.data.items[0].readByTrainerAt).toBeNull();

    const notifications = await request(app)
      .get('/api/v1/notifications')
      .set(auth(trainer.accessToken));
    expect(notifications.status).toBe(200);
    const chatNotification = notifications.body.data.items.find(
      (item: { type: string }) => item.type === 'chat.message',
    );
    expect(chatNotification).toBeTruthy();

    const unreadBefore = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set(auth(trainer.accessToken));
    expect(unreadBefore.body.data.count).toBeGreaterThan(0);

    const read = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/read`)
      .set(auth(trainer.accessToken))
      .send({});
    expect(read.status).toBe(200);
    expect(read.body.data.readAt).toBeTruthy();

    const afterRead = await request(app)
      .get(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(trainer.accessToken));
    expect(afterRead.body.data.items[0].readByTrainerAt).toBeTruthy();

    const marked = await request(app)
      .patch(`/api/v1/notifications/${chatNotification.id}/read`)
      .set(auth(trainer.accessToken));
    expect(marked.status).toBe(200);
    expect(marked.body.data.notification.isRead).toBe(true);
  });

  it('marks a conversation read when the request body is omitted', async () => {
    const { member, trainer } = await createFixture();
    const conversation = await request(app)
      .post('/api/v1/chat/conversations')
      .set(auth(member.accessToken))
      .send({ trainerId: trainer.trainerId });
    const conversationId = conversation.body.data.conversation.id as string;

    await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(member.accessToken))
      .send({ body: 'Hi coach', clientMessageId: 'client-empty-read' });

    const read = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/read`)
      .set(auth(trainer.accessToken));
    expect(read.status).toBe(200);
    expect(read.body.data.readAt).toBeTruthy();

    const afterRead = await request(app)
      .get(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(trainer.accessToken));
    expect(afterRead.body.data.items[0].readByTrainerAt).toBeTruthy();
  });

  it('archives conversations and blocks access when the assignment ends', async () => {
    const { admin, member, trainer, assignmentId } = await createFixture();
    const conversation = await request(app)
      .post('/api/v1/chat/conversations')
      .set(auth(member.accessToken))
      .send({ trainerId: trainer.trainerId });
    const conversationId = conversation.body.data.conversation.id as string;

    const ended = await request(app)
      .patch(`/api/v1/training/assignments/${assignmentId}/end`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Test completion' });
    expect(ended.status).toBe(200);

    const history = await request(app)
      .get(`/api/v1/chat/conversations/${conversationId}`)
      .set(auth(member.accessToken));
    expect(history.status).toBe(200);
    expect(history.body.data.conversation.status).toBe('archived');

    const archivedList = await request(app)
      .get('/api/v1/chat/conversations?status=archived')
      .set(auth(member.accessToken));
    expect(archivedList.status).toBe(200);
    expect(archivedList.body.data.items).toHaveLength(1);

    const activeList = await request(app)
      .get('/api/v1/chat/conversations')
      .set(auth(member.accessToken));
    expect(activeList.body.data.items).toHaveLength(0);

    const sendBlocked = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(trainer.accessToken))
      .send({ body: 'Should fail', clientMessageId: 'blocked-1' });
    expect(sendBlocked.status).toBe(409);
    expect(sendBlocked.body.error.code).toBe('CONVERSATION_ARCHIVED');

    const readBlocked = await request(app)
      .post(`/api/v1/chat/conversations/${conversationId}/read`)
      .set(auth(member.accessToken))
      .send({});
    expect(readBlocked.status).toBe(409);
    expect(readBlocked.body.error.code).toBe('CONVERSATION_ARCHIVED');

    const messages = await request(app)
      .get(`/api/v1/chat/conversations/${conversationId}/messages`)
      .set(auth(trainer.accessToken));
    expect(messages.status).toBe(200);
  });

  it('deduplicates notifications and enforces notification ownership', async () => {
    const member = await createAccount('member');
    const other = await createAccount('member');
    const input = {
      userIds: [member.userId, member.userId],
      type: 'membership.reminder' as const,
      category: 'system' as const,
      title: 'Duplicate guard',
      body: 'Only one notification should be stored.',
      dedupeKey: 'dedupe-chat-test',
      entityType: 'System',
      emailSubject: 'Duplicate guard',
      emailText: 'Only one notification should be stored.',
    };

    await notifyUsers(input);
    await notifyUsers(input);

    const stored = await NotificationModel.find({ user: member.userId });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.emailSent).toBe(true);

    const denied = await request(app)
      .patch(`/api/v1/notifications/${stored[0]!._id.toString()}/read`)
      .set(auth(other.accessToken));
    expect(denied.status).toBe(404);
  });
});
