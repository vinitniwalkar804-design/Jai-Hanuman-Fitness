import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AuditLogModel, MemberModel, UserModel, type UserRole } from '../../src/models/index.js';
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

async function registerAccount(): Promise<{ email: string; userId: string }> {
  const email = nextEmail('member');
  const registration = await request(app).post('/api/v1/auth/register').send({
    fullName: 'Member account',
    email,
    password: PASSWORD,
  });
  expect(registration.status).toBe(201);
  return { email, userId: registration.body.data.user.id as string };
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
      name: 'Kothrud',
      addressLine1: '12 Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      ...overrides,
    });
}

describe('member administration', () => {
  it('creates a profile for a verified member and supports search, update and status changes', async () => {
    const admin = await createAccount('admin');
    const memberUser = await createAccount('member');
    const duplicateUser = await createAccount('member');
    const generatedUser = await createAccount('member');
    const branch = await createBranch(admin.accessToken);
    const branchId = branch.body.data.branch.id as string;

    const forbidden = await request(app).get('/api/v1/members').set(auth(memberUser.accessToken));
    expect(forbidden.status).toBe(403);

    const created = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({
        userId: memberUser.userId,
        branchId,
        memberCode: 'jhf-1001',
        dateOfBirth: '1995-05-20',
        gender: 'female',
        heightCm: 165,
        weightKg: 62,
        goal: 'endurance',
        bloodGroup: 'b+',
        emergencyContact: {
          name: 'Ravi Rao',
          relationship: 'Sibling',
          phone: '+919876543210',
        },
        medicalNotes: 'Cleared for all activity.',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.member).toMatchObject({
      memberCode: 'JHF-1001',
      status: 'active',
      gender: 'female',
      heightCm: 165,
      weightKg: 62,
      goal: 'endurance',
      bloodGroup: 'B+',
      emergencyContact: {
        name: 'Ravi Rao',
        relationship: 'Sibling',
        phone: '+919876543210',
      },
      user: {
        id: memberUser.userId,
        email: memberUser.email,
        role: 'member',
        isEmailVerified: true,
      },
      branch: { id: branchId, name: 'Kothrud' },
    });
    const memberId = created.body.data.member.id as string;

    const duplicateUserAttempt = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: memberUser.userId, branchId });
    expect(duplicateUserAttempt.status).toBe(409);
    expect(duplicateUserAttempt.body.error.code).toBe('MEMBER_EXISTS');

    await MemberModel.create({
      user: duplicateUser.userId,
      memberCode: 'TAKEN-1',
      branch: branchId,
    });
    const generated = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: generatedUser.userId, branchId });
    expect(generated.status).toBe(201);
    expect(generated.body.data.member.memberCode).toMatch(/^JHF\d{6}$/);
    const generatedMemberId = generated.body.data.member.id as string;

    const duplicateCodeAttempt = await request(app)
      .patch(`/api/v1/members/${generatedMemberId}`)
      .set(auth(admin.accessToken))
      .send({ memberCode: 'taken-1' });
    expect(duplicateCodeAttempt.status).toBe(409);
    expect(duplicateCodeAttempt.body.error.code).toBe('MEMBER_CODE_IN_USE');

    const detail = await request(app)
      .get(`/api/v1/members/${memberId}`)
      .set(auth(admin.accessToken));
    expect(detail.status).toBe(200);
    expect(detail.body.data.member.medicalNotes).toBe('Cleared for all activity.');

    const emailSearch = await request(app)
      .get(`/api/v1/members?search=${encodeURIComponent(memberUser.email)}`)
      .set(auth(admin.accessToken));
    expect(emailSearch.status).toBe(200);
    expect(emailSearch.body.data.items).toHaveLength(1);

    const codeSearch = await request(app)
      .get('/api/v1/members?search=jhf-1001&status=active')
      .set(auth(admin.accessToken));
    expect(codeSearch.status).toBe(200);
    expect(codeSearch.body.data.items).toHaveLength(1);

    const branchFilter = await request(app)
      .get(`/api/v1/members?branchId=${branchId}`)
      .set(auth(admin.accessToken));
    expect(branchFilter.body.data.pagination.total).toBe(3);

    const updated = await request(app)
      .patch(`/api/v1/members/${memberId}`)
      .set(auth(admin.accessToken))
      .send({
        memberCode: 'jhf-2002',
        weightKg: 64,
        dateOfBirth: null,
        medicalNotes: null,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.member).toMatchObject({
      memberCode: 'JHF-2002',
      weightKg: 64,
      dateOfBirth: null,
      medicalNotes: null,
    });

    const futureBirthDate = await request(app)
      .patch(`/api/v1/members/${memberId}`)
      .set(auth(admin.accessToken))
      .send({ dateOfBirth: '2999-01-01' });
    expect(futureBirthDate.status).toBe(400);

    const injectedAccountField = await request(app)
      .patch(`/api/v1/members/${memberId}`)
      .set(auth(admin.accessToken))
      .send({ email: 'other@example.com' });
    expect(injectedAccountField.status).toBe(400);

    const suspended = await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'suspended' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data.member.status).toBe('suspended');

    await UserModel.updateOne({ _id: memberUser.userId }, { $set: { isActive: false } });
    const blockedActivation = await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'active' });
    expect(blockedActivation.status).toBe(409);
    expect(blockedActivation.body.error.code).toBe('MEMBER_USER_INACTIVE');

    await UserModel.updateOne({ _id: memberUser.userId }, { $set: { isActive: true } });
    const activated = await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'active' });
    expect(activated.status).toBe(200);
    expect(activated.body.data.member.status).toBe('active');

    const invalidStatus = await request(app)
      .patch(`/api/v1/members/${memberId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'deleted' });
    expect(invalidStatus.status).toBe(400);

    expect(await AuditLogModel.countDocuments({ action: 'member.created' })).toBe(2);
    expect(await AuditLogModel.countDocuments({ action: 'member.updated' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'member.status_changed' })).toBe(2);
    const createdAudit = await AuditLogModel.findOne({ action: 'member.created' }).lean();
    expect(JSON.stringify(createdAudit?.metadata)).not.toContain('Cleared for all activity.');
  });

  it('requires an eligible verified user and an active branch', async () => {
    const admin = await createAccount('admin');
    const trainer = await createAccount('trainer');
    const inactiveUser = await createAccount('member');
    const branch = await createBranch(admin.accessToken);
    const branchId = branch.body.data.branch.id as string;
    const pendingUser = await registerAccount();

    const trainerForbidden = await request(app)
      .get('/api/v1/members')
      .set(auth(trainer.accessToken));
    expect(trainerForbidden.status).toBe(403);

    const anonymous = await request(app).get('/api/v1/members');
    expect(anonymous.status).toBe(401);

    const unverified = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: pendingUser.userId, branchId });
    expect(unverified.status).toBe(409);
    expect(unverified.body.error.code).toBe('MEMBER_USER_UNVERIFIED');

    const trainerAccount = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: trainer.userId, branchId });
    expect(trainerAccount.status).toBe(409);
    expect(trainerAccount.body.error.code).toBe('MEMBER_USER_INELIGIBLE');

    const adminAccount = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: admin.userId, branchId });
    expect(adminAccount.status).toBe(409);
    expect(adminAccount.body.error.code).toBe('MEMBER_USER_INELIGIBLE');

    const missingUser = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: '507f1f77bcf86cd799439011', branchId });
    expect(missingUser.status).toBe(400);
    expect(missingUser.body.error.code).toBe('USER_NOT_FOUND');

    const missingMember = await request(app)
      .get('/api/v1/members/507f1f77bcf86cd799439011')
      .set(auth(admin.accessToken));
    expect(missingMember.status).toBe(404);
    expect(missingMember.body.error.code).toBe('MEMBER_NOT_FOUND');

    await UserModel.updateOne({ _id: inactiveUser.userId }, { $set: { isActive: false } });
    const inactive = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: inactiveUser.userId, branchId });
    expect(inactive.status).toBe(409);
    expect(inactive.body.error.code).toBe('MEMBER_USER_INACTIVE');

    const branchUser = await createAccount('member');
    const inactiveBranch = await createBranch(admin.accessToken, { name: 'Baner' });
    const inactiveBranchId = inactiveBranch.body.data.branch.id as string;
    await request(app)
      .patch(`/api/v1/branches/${inactiveBranchId}/status`)
      .set(auth(admin.accessToken))
      .send({ isActive: false });

    const rejectedBranch = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: branchUser.userId, branchId: inactiveBranchId });
    expect(rejectedBranch.status).toBe(400);
    expect(rejectedBranch.body.error.code).toBe('BRANCH_INACTIVE');

    const unknownField = await request(app)
      .post('/api/v1/members')
      .set(auth(admin.accessToken))
      .send({ userId: pendingUser.userId, branchId, password: 'Injection123' });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body.error.code).toBe('VALIDATION_ERROR');

    const badQuery = await request(app)
      .get('/api/v1/members?status=deleted&page=0')
      .set(auth(admin.accessToken));
    expect(badQuery.status).toBe(400);

    expect(await MemberModel.countDocuments()).toBe(0);
  });
});
