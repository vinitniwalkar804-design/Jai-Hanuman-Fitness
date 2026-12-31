import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AuditLogModel,
  MemberModel,
  MembershipPlanModel,
  TrainerProfileModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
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
  return `${prefix}.${sequence}@example.com`;
}

function verificationCode(): string {
  const outbox = getMockOutbox();
  const text = outbox[outbox.length - 1]?.message.text ?? '';
  const match = /code is (\d{6,8})/.exec(text);
  if (!match?.[1]) {
    throw new Error('Verification code missing from mock outbox.');
  }
  return match[1];
}

async function createAccount(role: UserRole = 'member'): Promise<{
  email: string;
  userId: string;
  accessToken: string;
}> {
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

  return { email, userId, accessToken: login.body.data.accessToken as string };
}

function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function createBranch(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<request.Response> {
  return request(app)
    .post('/api/v1/branches')
    .set(auth(token))
    .send({
      name: 'Andheri West',
      addressLine1: '12 Linking Road',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400053',
      ...overrides,
    });
}

async function createPlan(
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<request.Response> {
  return request(app)
    .post('/api/v1/plans')
    .set(auth(token))
    .send({
      name: 'Monthly Strength',
      description: 'Full access to the training floor for thirty days.',
      durationDays: 30,
      pricePaise: 250_000,
      ...overrides,
    });
}

describe('branch administration', () => {
  it('normalizes slugs, enforces admin access, and hides inactive branches from the public API', async () => {
    const admin = await createAccount('admin');
    const member = await createAccount('member');

    const forbidden = await createBranch(member.accessToken);
    expect(forbidden.status).toBe(403);

    const created = await createBranch(admin.accessToken, { name: '  Andheri West  ' });
    expect(created.status).toBe(201);
    expect(created.body.data.branch).toMatchObject({
      name: 'Andheri West',
      slug: 'andheri-west',
      city: 'Mumbai',
      isActive: true,
    });

    const duplicate = await createBranch(admin.accessToken, { name: 'Andheri West' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('SLUG_IN_USE');

    const publicList = await request(app).get('/api/v1/branches');
    expect(publicList.status).toBe(200);
    expect(publicList.body.data.items).toHaveLength(1);
    expect(publicList.body.data.pagination).toMatchObject({ page: 1, limit: 20, total: 1 });

    const branchId = created.body.data.branch.id as string;
    const deactivated = await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.branch.isActive).toBe(false);

    expect((await request(app).get('/api/v1/branches/andheri-west')).status).toBe(404);
    const adminList = await request(app)
      .get('/api/v1/branches/admin/all?isActive=false&page=1&limit=10')
      .set(auth(admin.accessToken));
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.items).toHaveLength(1);

    const audit = await AuditLogModel.findOne({ action: 'branch.status_changed' });
    expect(audit?.entityId?.toString()).toBe(branchId);
  });

  it('validates query parameters and update payloads', async () => {
    const admin = await createAccount('admin');
    const created = await createBranch(admin.accessToken);

    const badQuery = await request(app)
      .get('/api/v1/branches/admin/all?page=0&isActive=maybe')
      .set(auth(admin.accessToken));
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error.code).toBe('VALIDATION_ERROR');

    const badUpdate = await request(app)
      .patch(`/api/v1/branches/${created.body.data.branch.id}`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    expect(badUpdate.status).toBe(400);
    expect(badUpdate.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('trainer administration', () => {
  it('links a verified member account and promotes the role without accepting account fields', async () => {
    const admin = await createAccount('admin');
    const member = await createAccount('member');
    const branch = await createBranch(admin.accessToken);
    const branchId = branch.body.data.branch.id as string;

    const created = await request(app)
      .post('/api/v1/trainers')
      .set(auth(admin.accessToken))
      .send({
        userId: member.userId,
        branches: [branchId],
        bio: 'Strength and movement coach.',
        specializations: ['Strength', 'Mobility'],
        experienceYears: 7,
        password: 'Injection123',
      });
    expect(created.status).toBe(400);
    expect(created.body.error.code).toBe('VALIDATION_ERROR');

    const valid = await request(app)
      .post('/api/v1/trainers')
      .set(auth(admin.accessToken))
      .send({
        userId: member.userId,
        branches: [branchId],
        bio: 'Strength and movement coach.',
        specializations: ['Strength', 'Mobility'],
        experienceYears: 7,
      });
    expect(valid.status).toBe(201);
    expect(valid.body.data.trainer).toMatchObject({
      user: { id: member.userId, role: 'trainer', isEmailVerified: true },
      experienceYears: 7,
      isActive: true,
    });
    expect(valid.body.data.trainer.branches[0]).toMatchObject({
      id: branchId,
      name: 'Andheri West',
    });

    const user = await UserModel.findById(member.userId);
    expect(user?.role).toBe('trainer');

    const duplicate = await request(app)
      .post('/api/v1/trainers')
      .set(auth(admin.accessToken))
      .send({ userId: member.userId });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('TRAINER_EXISTS');

    const list = await request(app)
      .get(`/api/v1/trainers/admin/all?search=${encodeURIComponent(member.email)}`)
      .set(auth(admin.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);

    const profileId = valid.body.data.trainer.id as string;
    const deactivated = await request(app)
      .patch(`/api/v1/trainers/${profileId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const stillTrainer = await UserModel.findById(member.userId);
    expect(stillTrainer?.role).toBe('trainer');
    expect(await TrainerProfileModel.countDocuments()).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'trainer.created' })).toBe(1);
  });

  it('rejects inactive branch assignments and users with member profiles', async () => {
    const admin = await createAccount('admin');
    const branch = await createBranch(admin.accessToken);
    const branchId = branch.body.data.branch.id as string;
    await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });

    const trainerUser = await createAccount('member');
    const inactiveBranch = await request(app)
      .post('/api/v1/trainers')
      .set(auth(admin.accessToken))
      .send({ userId: trainerUser.userId, branches: [branchId] });
    expect(inactiveBranch.status).toBe(400);
    expect(inactiveBranch.body.error.code).toBe('BRANCH_INACTIVE');

    const activated = await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: true });
    expect(activated.status).toBe(200);

    const memberUser = await createAccount('member');
    await MemberModel.create({
      user: memberUser.userId,
      memberCode: 'MEMBER-001',
      branch: branchId,
      status: 'active',
    });

    const rejected = await request(app)
      .post('/api/v1/trainers')
      .set(auth(admin.accessToken))
      .send({ userId: memberUser.userId });
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('TRAINER_MEMBER_PROFILE_EXISTS');
  });
});

describe('membership plan administration', () => {
  it('keeps prices in integer paise and shows only active plans publicly', async () => {
    const admin = await createAccount('admin');
    const member = await createAccount('member');
    const branch = await createBranch(admin.accessToken);
    const branchId = branch.body.data.branch.id as string;

    const globalPlan = await createPlan(admin.accessToken);
    expect(globalPlan.status).toBe(201);
    expect(globalPlan.body.data.plan).toMatchObject({
      slug: 'monthly-strength',
      pricePaise: 250_000,
      currency: 'INR',
      branchIds: [],
      isActive: true,
    });

    const branchPlan = await createPlan(admin.accessToken, {
      name: 'Andheri Quarterly',
      durationDays: 90,
      pricePaise: 650_000,
      branchIds: [branchId],
      features: ['All equipment', 'Monthly review'],
    });
    expect(branchPlan.status).toBe(201);

    const fractional = await createPlan(admin.accessToken, {
      name: 'Fractional Price',
      pricePaise: 12.5,
    });
    expect(fractional.status).toBe(400);

    const alternatePrice = await createPlan(admin.accessToken, {
      name: 'Alternate Price',
      price: 2500,
    });
    expect(alternatePrice.status).toBe(400);

    const publicList = await request(app).get(`/api/v1/plans?branchId=${branchId}`);
    expect(publicList.status).toBe(200);
    expect(publicList.body.data.items).toHaveLength(2);
    expect(publicList.body.data.items[0].allBranches).toBe(true);

    const invalidBranch = await request(app).get('/api/v1/plans?branchId=not-an-id');
    expect(invalidBranch.status).toBe(400);

    const forbidden = await request(app)
      .get('/api/v1/plans/admin/all')
      .set(auth(member.accessToken));
    expect(forbidden.status).toBe(403);

    const branchPlanId = branchPlan.body.data.plan.id as string;
    const deactivated = await request(app)
      .patch(`/api/v1/plans/${branchPlanId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const publicAfter = await request(app).get('/api/v1/plans');
    expect(publicAfter.body.data.items).toHaveLength(1);
    expect((await request(app).get('/api/v1/plans/andheri-quarterly')).status).toBe(404);

    const adminInactive = await request(app)
      .get('/api/v1/plans/admin/all?isActive=false')
      .set(auth(admin.accessToken));
    expect(adminInactive.body.data.items).toHaveLength(1);

    expect(await MembershipPlanModel.countDocuments({ slug: 'fractional-price' })).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: 'plan.status_changed' })).toBe(1);
  });

  it('updates plan details and rejects duplicate slugs', async () => {
    const admin = await createAccount('admin');
    const first = await createPlan(admin.accessToken);
    const second = await createPlan(admin.accessToken, {
      name: 'Annual Strength',
      durationDays: 365,
      pricePaise: 2_500_000,
    });

    const duplicate = await request(app)
      .patch(`/api/v1/plans/${second.body.data.plan.id}`)
      .set(auth(admin.accessToken))
      .send({ slug: first.body.data.plan.slug });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('SLUG_IN_USE');

    const updated = await request(app)
      .patch(`/api/v1/plans/${second.body.data.plan.id}`)
      .set(auth(admin.accessToken))
      .send({ pricePaise: 2_750_000, features: ['Priority support'] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.plan).toMatchObject({
      pricePaise: 2_750_000,
      features: ['Priority support'],
    });
  });
});
