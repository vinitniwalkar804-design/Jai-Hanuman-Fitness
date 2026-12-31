import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AttendanceModel,
  AuditLogModel,
  BranchModel,
  MemberModel,
  MembershipPlanModel,
  QrTokenModel,
  SubscriptionModel,
  TrainerProfileModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { addIstDays, istDateKey } from '../../src/utils/date.util.js';
import { createOpaqueToken, hashOpaqueToken } from '../../src/utils/tokens.js';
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

async function createBranch(adminToken: string, name: string): Promise<string> {
  const branch = await request(app).post('/api/v1/branches').set(auth(adminToken)).send({
    name,
    addressLine1: '12 Main Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
  });

  expect(branch.status).toBe(201);
  return branch.body.data.branch.id as string;
}

async function createMemberWithSubscription(params: {
  adminToken: string;
  adminUserId: string;
  branchName: string;
}): Promise<{
  email: string;
  userId: string;
  accessToken: string;
  memberId: string;
  branchId: string;
  subscriptionId: string;
}> {
  const memberUser = await createAccount('member');
  const branchId = await createBranch(params.adminToken, params.branchName);

  const member = await request(app)
    .post('/api/v1/members')
    .set(auth(params.adminToken))
    .send({ userId: memberUser.userId, branchId });
  expect(member.status).toBe(201);
  const memberId = member.body.data.member.id as string;

  const plan = await MembershipPlanModel.create({
    name: `Monthly ${sequence}`,
    slug: `monthly-${sequence}`,
    description: 'A monthly membership plan for attendance tests.',
    durationDays: 30,
    pricePaise: 200_000,
    branchIds: [branchId],
  });

  const subscription = await SubscriptionModel.create({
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
    createdBy: params.adminUserId,
  });

  return {
    ...memberUser,
    memberId,
    branchId,
    subscriptionId: subscription._id.toString(),
  };
}

describe('attendance', () => {
  it('returns a clear not-found error for member attendance endpoints when no member profile exists', async () => {
    const member = await createAccount('member');

    const current = await request(app)
      .get('/api/v1/attendance/me/current')
      .set(auth(member.accessToken));
    expect(current.status).toBe(404);
    expect(current.body.error.code).toBe('MEMBER_PROFILE_NOT_FOUND');

    const stats = await request(app)
      .get('/api/v1/attendance/me/stats')
      .set(auth(member.accessToken));
    expect(stats.status).toBe(404);
    expect(stats.body.error.code).toBe('MEMBER_PROFILE_NOT_FOUND');

    const history = await request(app).get('/api/v1/attendance/me').set(auth(member.accessToken));
    expect(history.status).toBe(404);
    expect(history.body.error.code).toBe('MEMBER_PROFILE_NOT_FOUND');
  });

  it('issues single-use QR tokens and records the check-in/check-out lifecycle', async () => {
    const admin = await createAccount('admin');
    const member = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Kothrud ${sequence}`,
    });

    const current = await request(app)
      .get('/api/v1/attendance/me/current')
      .set(auth(member.accessToken));
    expect(current.status).toBe(200);
    expect(current.body.data).toMatchObject({ checkedIn: false, attendance: null });

    const qr = await request(app).get('/api/v1/attendance/qr').set(auth(member.accessToken));
    expect(qr.status).toBe(200);
    expect(qr.body.data.qr.token.length).toBeGreaterThanOrEqual(32);
    expect(qr.body.data.qr.ttlSeconds).toBe(60);
    const token = qr.body.data.qr.token as string;

    const memberCannotScan = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(member.accessToken))
      .send({ token });
    expect(memberCannotScan.status).toBe(403);

    const scan = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token });
    expect(scan.status).toBe(201);
    expect(scan.body.data.attendance).toMatchObject({
      member: { id: member.memberId, fullName: 'member account' },
      branch: { id: member.branchId },
      method: 'qr',
      status: 'present',
      source: 'admin',
      checkOutAt: null,
    });
    const attendanceId = scan.body.data.attendance.id as string;

    const reused = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('QR_ALREADY_USED');

    const afterCheckIn = await request(app)
      .get('/api/v1/attendance/me/current')
      .set(auth(member.accessToken));
    expect(afterCheckIn.body.data.checkedIn).toBe(true);
    expect(afterCheckIn.body.data.attendance.id).toBe(attendanceId);

    const memberStats = await request(app)
      .get('/api/v1/attendance/me/stats')
      .set(auth(member.accessToken));
    expect(memberStats.body.data).toMatchObject({
      totalVisits: 1,
      thisMonthVisits: 1,
      currentStreak: 1,
    });

    const today = await request(app)
      .get('/api/v1/attendance/branch/today')
      .set(auth(admin.accessToken));
    expect(today.status).toBe(200);
    expect(today.body.data.summary).toEqual({ total: 1, currentlyIn: 1, checkedOut: 0 });
    expect(today.body.data.items).toHaveLength(1);

    const adminList = await request(app)
      .get(`/api/v1/attendance?date=${istDateKey()}`)
      .set(auth(admin.accessToken));
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.pagination.total).toBe(1);
    expect(adminList.body.data.items[0].id).toBe(attendanceId);

    const checkout = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}/checkout`)
      .set(auth(admin.accessToken))
      .send({});
    expect(checkout.status).toBe(200);
    expect(checkout.body.data.attendance).toMatchObject({
      status: 'left',
      durationMinutes: 0,
    });
    expect(checkout.body.data.attendance.checkOutAt).toBeTruthy();

    const duplicateCheckout = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}/checkout`)
      .set(auth(admin.accessToken))
      .send({});
    expect(duplicateCheckout.status).toBe(409);
    expect(duplicateCheckout.body.error.code).toBe('ALREADY_CHECKED_OUT');

    const stats = await request(app)
      .get(`/api/v1/attendance/stats?date=${istDateKey()}`)
      .set(auth(admin.accessToken));
    expect(stats.status).toBe(200);
    expect(stats.body.data).toMatchObject({
      totalVisits: 1,
      uniqueMembers: 1,
      currentlyCheckedIn: 0,
      averageDurationMinutes: 0,
    });

    const history = await request(app).get('/api/v1/attendance/me').set(auth(member.accessToken));
    expect(history.status).toBe(200);
    expect(history.body.data.items).toHaveLength(1);

    const nextQr = await request(app).get('/api/v1/attendance/qr').set(auth(member.accessToken));
    const selfCheckIn = await request(app)
      .post('/api/v1/attendance/check-in')
      .set(auth(member.accessToken))
      .send({ token: nextQr.body.data.qr.token });
    expect(selfCheckIn.status).toBe(409);
    expect(selfCheckIn.body.error.code).toBe('DUPLICATE_ATTENDANCE');
  });

  it('supports manual marking, trainer branch scoping and audited corrections', async () => {
    const admin = await createAccount('admin');
    const trainer = await createAccount('trainer');
    const first = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Kothrud ${sequence}`,
    });
    const second = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Baner ${sequence}`,
    });

    await TrainerProfileModel.create({
      user: trainer.userId,
      branches: [first.branchId],
      isActive: true,
    });

    const manual = await request(app)
      .post('/api/v1/attendance/manual')
      .set(auth(trainer.accessToken))
      .send({ memberId: first.memberId, notes: 'Front desk check-in' });
    expect(manual.status).toBe(201);
    expect(manual.body.data.attendance).toMatchObject({
      member: { id: first.memberId },
      method: 'manual',
      status: 'present',
      notes: 'Front desk check-in',
    });
    const attendanceId = manual.body.data.attendance.id as string;

    const duplicateManual = await request(app)
      .post('/api/v1/attendance/manual')
      .set(auth(trainer.accessToken))
      .send({ memberId: first.memberId });
    expect(duplicateManual.status).toBe(409);
    expect(duplicateManual.body.error.code).toBe('DUPLICATE_ATTENDANCE');

    const outOfScopeManual = await request(app)
      .post('/api/v1/attendance/manual')
      .set(auth(trainer.accessToken))
      .send({ memberId: second.memberId });
    expect(outOfScopeManual.status).toBe(403);
    expect(outOfScopeManual.body.error.code).toBe('BRANCH_FORBIDDEN');

    const trainerCorrection = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}`)
      .set(auth(trainer.accessToken))
      .send({ notes: 'Trainer edit' });
    expect(trainerCorrection.status).toBe(403);

    const missingReason = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}`)
      .set(auth(admin.accessToken))
      .send({ checkInAt: new Date(Date.now() - 60_000).toISOString() });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.error.code).toBe('CORRECTION_REASON_REQUIRED');

    const futureCorrection = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}`)
      .set(auth(admin.accessToken))
      .send({
        checkInAt: new Date(Date.now() + 3_600_000).toISOString(),
        reason: 'Future test',
      });
    expect(futureCorrection.status).toBe(400);
    expect(futureCorrection.body.error.code).toBe('INVALID_TIME_RANGE');

    const correctedCheckIn = new Date(Date.now() - 60_000).toISOString();
    const correction = await request(app)
      .patch(`/api/v1/attendance/${attendanceId}`)
      .set(auth(admin.accessToken))
      .send({ checkInAt: correctedCheckIn, reason: 'Corrected arrival time' });
    expect(correction.status).toBe(200);
    expect(correction.body.data.attendance.corrections).toHaveLength(1);
    expect(correction.body.data.attendance.corrections[0]).toMatchObject({
      field: 'checkInAt',
      reason: 'Corrected arrival time',
    });

    await AttendanceModel.create({
      member: first.memberId,
      branch: first.branchId,
      date: addIstDays(istDateKey(), -1),
      checkInAt: new Date(Date.now() - 86_400_000),
      method: 'manual',
      status: 'invalid',
      source: 'admin',
    });

    const memberStats = await request(app)
      .get('/api/v1/attendance/me/stats')
      .set(auth(first.accessToken));
    expect(memberStats.body.data.totalVisits).toBe(1);

    await BranchModel.updateOne({ _id: second.branchId }, { $set: { isActive: false } });
    const unavailableBranch = await request(app)
      .get('/api/v1/attendance/qr')
      .set(auth(second.accessToken));
    expect(unavailableBranch.status).toBe(403);
    expect(unavailableBranch.body.error.code).toBe('BRANCH_UNAVAILABLE');

    expect(await AuditLogModel.countDocuments({ action: 'attendance.manual_marked' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'attendance.corrected' })).toBe(1);
  });

  it('rotates and revokes QR credentials without exposing the raw token', async () => {
    const admin = await createAccount('admin');
    const member = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Pune ${sequence}`,
    });

    const firstResponse = await request(app)
      .get('/api/v1/attendance/qr')
      .set(auth(member.accessToken));
    expect(firstResponse.status).toBe(200);
    const first = firstResponse.body.data.qr;
    expect(Object.keys(first).sort()).toEqual(['expiresAt', 'token', 'ttlSeconds']);

    const stored = await QrTokenModel.findOne().select('+tokenHash');
    expect(stored?.tokenHash).toBeTruthy();
    expect(stored?.tokenHash).not.toBe(first.token);
    expect(JSON.stringify(firstResponse.body)).not.toContain(stored!.tokenHash);

    const regeneratedResponse = await request(app)
      .post('/api/v1/attendance/qr/regenerate')
      .set(auth(member.accessToken));
    expect(regeneratedResponse.status).toBe(200);
    const regenerated = regeneratedResponse.body.data.qr;
    expect(regenerated.token).not.toBe(first.token);

    const oldScan = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token: first.token });
    expect(oldScan.status).toBe(410);
    expect(oldScan.body.error.code).toBe('QR_REVOKED');

    const revoke = await request(app)
      .post('/api/v1/attendance/qr/revoke')
      .set(auth(member.accessToken));
    expect(revoke.status).toBe(200);
    expect(revoke.body.data).toEqual({ revoked: 1 });

    const revokedScan = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token: regenerated.token });
    expect(revokedScan.status).toBe(410);
    expect(revokedScan.body.error.code).toBe('QR_REVOKED');

    const freshResponse = await request(app)
      .get('/api/v1/attendance/qr')
      .set(auth(member.accessToken));
    const fresh = freshResponse.body.data.qr;
    const scan = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token: fresh.token });
    expect(scan.status).toBe(201);
    expect(JSON.stringify(scan.body)).not.toContain(fresh.token);
    expect(JSON.stringify(scan.body)).not.toContain('tokenHash');

    const audit = await AuditLogModel.find({ action: 'attendance.check_in' }).lean();
    expect(JSON.stringify(audit)).not.toContain(fresh.token);
  });

  it('rejects invalid, expired, foreign and ineligible QR codes', async () => {
    const admin = await createAccount('admin');
    const first = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Pune ${sequence}`,
    });
    const second = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Nashik ${sequence}`,
    });

    const firstQr = await request(app).get('/api/v1/attendance/qr').set(auth(first.accessToken));
    const secondQr = await request(app).get('/api/v1/attendance/qr').set(auth(second.accessToken));

    const foreign = await request(app)
      .post('/api/v1/attendance/check-in')
      .set(auth(second.accessToken))
      .send({ token: firstQr.body.data.qr.token });
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe('QR_NOT_OWNED');

    const invalid = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token: createOpaqueToken(32) });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('QR_INVALID');

    const expiredRaw = createOpaqueToken(32);
    await QrTokenModel.create({
      member: first.memberId,
      branch: first.branchId,
      tokenHash: hashOpaqueToken(expiredRaw),
      purpose: 'attendance',
      expiresAt: new Date(Date.now() - 1_000),
    });
    const expired = await request(app)
      .post('/api/v1/attendance/scan')
      .set(auth(admin.accessToken))
      .send({ token: expiredRaw });
    expect(expired.status).toBe(410);
    expect(expired.body.error.code).toBe('QR_EXPIRED');

    await MemberModel.updateOne({ _id: first.memberId }, { $set: { status: 'suspended' } });
    const inactiveMember = await request(app)
      .post('/api/v1/attendance/check-in')
      .set(auth(first.accessToken))
      .send({ token: firstQr.body.data.qr.token });
    expect(inactiveMember.status).toBe(403);
    expect(inactiveMember.body.error.code).toBe('MEMBER_NOT_ACTIVE');
    await MemberModel.updateOne({ _id: first.memberId }, { $set: { status: 'active' } });

    await SubscriptionModel.updateOne(
      { _id: first.subscriptionId },
      { $set: { endDate: new Date(Date.now() - 3 * 3_600_000) } },
    );
    const noSubscription = await request(app)
      .get('/api/v1/attendance/qr')
      .set(auth(first.accessToken));
    expect(noSubscription.status).toBe(403);
    expect(noSubscription.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    await SubscriptionModel.updateOne(
      { _id: first.subscriptionId },
      {
        $set: {
          status: 'active',
          endDate: new Date(Date.now() + 30 * 86_400_000),
        },
      },
    );
    const otherBranch = await createBranch(admin.accessToken, `Solapur ${sequence}`);
    await SubscriptionModel.updateOne(
      { _id: first.subscriptionId },
      { $set: { branch: otherBranch } },
    );
    const wrongBranch = await request(app)
      .get('/api/v1/attendance/qr')
      .set(auth(first.accessToken));
    expect(wrongBranch.status).toBe(403);
    expect(wrongBranch.body.error.code).toBe('BRANCH_NOT_ELIGIBLE');

    expect(secondQr.body.data.qr.token).not.toBe(firstQr.body.data.qr.token);
  });

  it('admits only one of two concurrent scans and does not consume a rejected daily-limit token', async () => {
    const admin = await createAccount('admin');
    const member = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Aurangabad ${sequence}`,
    });

    const firstQr = await request(app).get('/api/v1/attendance/qr').set(auth(member.accessToken));
    const secondRaw = createOpaqueToken(32);
    await QrTokenModel.create({
      member: member.memberId,
      branch: member.branchId,
      tokenHash: hashOpaqueToken(secondRaw),
      purpose: 'attendance',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const responses = await Promise.all([
      request(app)
        .post('/api/v1/attendance/scan')
        .set(auth(admin.accessToken))
        .send({ token: firstQr.body.data.qr.token }),
      request(app)
        .post('/api/v1/attendance/scan')
        .set(auth(admin.accessToken))
        .send({ token: secondRaw }),
    ]);

    expect(responses.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await AttendanceModel.countDocuments({ member: member.memberId })).toBe(1);

    const nextQr = await request(app).get('/api/v1/attendance/qr').set(auth(member.accessToken));
    const duplicate = await request(app)
      .post('/api/v1/attendance/check-in')
      .set(auth(member.accessToken))
      .send({ token: nextQr.body.data.qr.token });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_ATTENDANCE');

    const unconsumed = await QrTokenModel.findOne({
      tokenHash: hashOpaqueToken(nextQr.body.data.qr.token),
    }).select('+tokenHash');
    expect(unconsumed?.usedAt).toBeFalsy();
  });

  it('paginates history, filters the admin list and keeps corrected business days consistent', async () => {
    const admin = await createAccount('admin');
    const member = await createMemberWithSubscription({
      adminToken: admin.accessToken,
      adminUserId: admin.userId,
      branchName: `Kolhapur ${sequence}`,
    });
    const dateKey = istDateKey();
    const previousDay = addIstDays(dateKey, -1);

    const open = await AttendanceModel.create({
      member: member.memberId,
      branch: member.branchId,
      date: dateKey,
      checkInAt: new Date(Date.now() - 10 * 60_000),
      method: 'manual',
      status: 'present',
      source: 'admin',
    });
    await AttendanceModel.create({
      member: member.memberId,
      branch: member.branchId,
      date: dateKey,
      checkInAt: new Date(Date.now() - 3 * 3_600_000),
      checkOutAt: new Date(Date.now() - 2 * 3_600_000),
      method: 'manual',
      status: 'left',
      source: 'admin',
    });
    await AttendanceModel.create({
      member: member.memberId,
      branch: member.branchId,
      date: previousDay,
      checkInAt: new Date(Date.now() - 86_400_000),
      checkOutAt: new Date(Date.now() - 86_340_000),
      method: 'manual',
      status: 'left',
      source: 'admin',
    });

    const history = await request(app)
      .get('/api/v1/attendance/me?page=2&limit=1')
      .set(auth(member.accessToken));
    expect(history.status).toBe(200);
    expect(history.body.data.pagination).toMatchObject({ page: 2, limit: 1, total: 3 });
    expect(history.body.data.items).toHaveLength(1);

    const filtered = await request(app)
      .get(
        `/api/v1/attendance?from=${previousDay}&to=${dateKey}&status=left&branchId=${member.branchId}`,
      )
      .set(auth(admin.accessToken));
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.pagination.total).toBe(2);

    const stats = await request(app)
      .get(`/api/v1/attendance/stats?from=${previousDay}&to=${dateKey}`)
      .set(auth(admin.accessToken));
    expect(stats.status).toBe(200);
    expect(stats.body.data).toMatchObject({ totalVisits: 3, uniqueMembers: 1 });
    expect(stats.body.data.byDate).toHaveLength(2);

    const oversizedRange = await request(app)
      .get('/api/v1/attendance/stats?from=2000-01-01&to=2026-12-31')
      .set(auth(admin.accessToken));
    expect(oversizedRange.status).toBe(400);

    const correctedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const corrected = await request(app)
      .patch(`/api/v1/attendance/${open._id.toString()}`)
      .set(auth(admin.accessToken))
      .send({ checkInAt: correctedAt, reason: 'Backdated entry' });
    expect(corrected.status).toBe(200);
    expect(corrected.body.data.attendance.date).toBe(istDateKey(new Date(correctedAt)));
    expect(corrected.body.data.attendance.corrections).toHaveLength(1);

    const correctionAudit = await AuditLogModel.findOne({
      action: 'attendance.corrected',
    }).lean();
    expect((correctionAudit?.metadata as { fields?: string } | undefined)?.fields).toContain(
      'date',
    );

    const conflictingCorrection = await request(app)
      .patch(`/api/v1/attendance/${open._id.toString()}`)
      .set(auth(admin.accessToken))
      .send({ checkInAt: new Date(Date.now() - 10 * 60_000).toISOString(), reason: 'Move back' });
    expect(conflictingCorrection.status).toBe(409);
    expect(conflictingCorrection.body.error.code).toBe('DUPLICATE_ATTENDANCE');
  });
});
