import type { MongoMemoryServer } from 'mongodb-memory-server';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AttendanceModel,
  AuditLogModel,
  BranchModel,
  MemberModel,
  PaymentModel,
  SubscriptionModel,
  TrainerAvailabilityModel,
  TrainerProfileModel,
  TrainingSessionModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { istDateKey, startOfIstDay } from '../../src/utils/date.util.js';
import { sanitizeCsvCell } from '../../src/utils/csv.util.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

const app = createApp();
const PASSWORD = 'Password123';
const WEEK_DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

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
  const text = getMockOutbox().at(-1)?.message.text ?? '';
  const match = /code is (\d{6,8})/.exec(text);
  if (!match?.[1]) {
    throw new Error('Verification code missing from mock outbox.');
  }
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

async function seedAnalyticsData() {
  const admin = await createAccount('admin');
  const branch = await BranchModel.create({
    name: 'Analytics Branch',
    slug: `analytics-branch-${sequence}`,
    addressLine1: '1 Test Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
  });
  const memberOne = await createAccount('member');
  const memberTwo = await createAccount('member');

  const [recordOne, recordTwo] = await MemberModel.create([
    {
      user: new Types.ObjectId(memberOne.userId),
      memberCode: `ANA${sequence}1`,
      branch: branch._id,
      status: 'active',
      joiningDate: new Date(),
    },
    {
      user: new Types.ObjectId(memberTwo.userId),
      memberCode: `ANA${sequence}2`,
      branch: branch._id,
      status: 'active',
      joiningDate: new Date(),
    },
  ]);

  const now = new Date();
  const planId = new Types.ObjectId();
  const [activeSubscription, cancelledSubscription, pendingSubscription] =
    await SubscriptionModel.create([
      {
        member: recordOne!._id,
        plan: planId,
        branch: branch._id,
        status: 'active',
        startDate: new Date(now.getTime() - 86_400_000),
        endDate: new Date(now.getTime() + 30 * 86_400_000),
        planName: '=HYPERLINK("http://example.com","unsafe")',
        planSlug: 'analytics-plan',
        durationDays: 30,
        pricePaise: 150_000,
        finalAmountPaise: 150_000,
        createdBy: new Types.ObjectId(admin.userId),
      },
      {
        member: recordTwo!._id,
        plan: planId,
        branch: branch._id,
        status: 'cancelled',
        startDate: new Date(now.getTime() - 86_400_000),
        endDate: new Date(now.getTime() + 30 * 86_400_000),
        planName: 'Analytics Plan',
        planSlug: 'analytics-plan',
        durationDays: 30,
        pricePaise: 50_000,
        finalAmountPaise: 50_000,
        createdBy: new Types.ObjectId(admin.userId),
      },
      {
        member: recordOne!._id,
        plan: planId,
        branch: branch._id,
        status: 'pending_payment',
        startDate: new Date(now.getTime() - 86_400_000),
        endDate: new Date(now.getTime() + 30 * 86_400_000),
        planName: 'Analytics Plan',
        planSlug: 'analytics-plan',
        durationDays: 30,
        pricePaise: 100_000,
        finalAmountPaise: 100_000,
        createdBy: new Types.ObjectId(admin.userId),
      },
    ]);

  await PaymentModel.create([
    {
      subscription: activeSubscription!._id,
      member: recordOne!._id,
      branch: branch._id,
      status: 'captured',
      amountPaise: 150_000,
      capturedAt: now,
      verifiedAt: now,
      createdBy: new Types.ObjectId(admin.userId),
    },
    {
      subscription: cancelledSubscription!._id,
      member: recordTwo!._id,
      branch: branch._id,
      status: 'captured',
      amountPaise: 50_000,
      capturedAt: now,
      verifiedAt: now,
      createdBy: new Types.ObjectId(admin.userId),
    },
    {
      subscription: pendingSubscription!._id,
      member: recordOne!._id,
      branch: branch._id,
      status: 'created',
      amountPaise: 100_000,
      createdBy: new Types.ObjectId(admin.userId),
    },
    {
      subscription: activeSubscription!._id,
      member: recordOne!._id,
      branch: branch._id,
      status: 'failed',
      amountPaise: 9_900,
      failedAt: now,
      createdBy: new Types.ObjectId(admin.userId),
    },
  ]);

  const dateKey = istDateKey(now);
  await AttendanceModel.create({
    member: recordOne!._id,
    branch: branch._id,
    subscription: activeSubscription!._id,
    date: dateKey,
    checkInAt: now,
    checkOutAt: new Date(now.getTime() + 3_600_000),
    status: 'left',
    method: 'manual',
    source: 'admin',
  });

  const trainer = await createAccount('trainer');
  const trainerProfile = await TrainerProfileModel.create({
    user: new Types.ObjectId(trainer.userId),
    branches: [branch._id],
    isActive: true,
  });
  const parsed = new Date(`${dateKey}T00:00:00Z`);
  const day = WEEK_DAYS[(parsed.getUTCDay() + 6) % 7]!;
  await TrainerAvailabilityModel.create({
    trainer: trainerProfile._id,
    slotMinutes: 60,
    bufferMinutes: 0,
    weeklySlots: [
      {
        day,
        startTime: '09:00',
        endTime: '17:00',
        breakStart: '13:00',
        breakEnd: '14:00',
      },
    ],
  });
  const sessionStart = new Date(startOfIstDay(dateKey).getTime() + 10 * 3_600_000);
  await TrainingSessionModel.create({
    member: recordOne!._id,
    trainer: trainerProfile._id,
    branch: branch._id,
    assignment: new Types.ObjectId(),
    dateKey,
    startMinute: 600,
    endMinute: 660,
    durationMinutes: 60,
    startsAt: sessionStart,
    endsAt: new Date(sessionStart.getTime() + 3_600_000),
    status: 'completed',
    source: 'staff_created',
    busyMinutes: [],
    createdBy: new Types.ObjectId(admin.userId),
  });

  return { admin, branch, memberOne, memberTwo };
}

describe('analytics reporting', () => {
  it('requires an admin account', async () => {
    const { memberOne } = await seedAnalyticsData();

    const anonymous = await request(app).get('/api/v1/analytics/overview');
    expect(anonymous.status).toBe(401);

    const member = await request(app)
      .get('/api/v1/analytics/overview')
      .set(auth(memberOne.accessToken));
    expect(member.status).toBe(403);
  });

  it('reports KPIs from verified records and preserves captured revenue on cancelled subscriptions', async () => {
    const { admin } = await seedAnalyticsData();

    const overview = await request(app)
      .get('/api/v1/analytics/overview?preset=today')
      .set(auth(admin.accessToken));
    expect(overview.status).toBe(200);
    expect(overview.body.data.kpis).toMatchObject({
      totalMembers: 2,
      activeMembers: 2,
      newMembers: 2,
      activePaidSubscriptions: 1,
      pendingPaymentSubscriptions: 1,
      capturedPaise: 200_000,
      visits: 1,
      checkedInNow: 0,
      activeTrainers: 1,
    });

    const revenue = await request(app)
      .get('/api/v1/analytics/revenue?preset=today')
      .set(auth(admin.accessToken));
    expect(revenue.status).toBe(200);
    expect(revenue.body.data.pendingPaise).toBe(100_000);
    expect(revenue.body.data.failedPayments).toBe(1);
    expect(revenue.body.data.capturedBySubscriptionStatus.cancelled).toBe(1);
    expect(revenue.body.data.capturedBySubscriptionAmountPaise.cancelled).toBe(50_000);
    expect(revenue.body.data.reconciliationRequiredPayments).toBe(0);
  });

  it('reports trainer utilization only when availability exists', async () => {
    const { admin } = await seedAnalyticsData();

    const trainers = await request(app)
      .get('/api/v1/analytics/trainers?preset=today')
      .set(auth(admin.accessToken));
    expect(trainers.status).toBe(200);
    expect(trainers.body.data.activeTrainers).toBe(1);
    expect(trainers.body.data.sessionStatusBreakdown.completed).toBe(1);
    expect(trainers.body.data.byTrainer).toHaveLength(1);
    expect(trainers.body.data.byTrainer[0].bookedMinutes).toBe(60);
    expect(trainers.body.data.byTrainer[0].utilizationPercent).toBeGreaterThan(0);
  });

  it('filters by branch and validates custom ranges', async () => {
    const { admin, branch } = await seedAnalyticsData();

    const filtered = await request(app)
      .get(`/api/v1/analytics/overview?preset=today&branchId=${branch.id}`)
      .set(auth(admin.accessToken));
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.range.branchId).toBe(String(branch._id));
    expect(filtered.body.data.kpis.capturedPaise).toBe(200_000);

    const missingDates = await request(app)
      .get('/api/v1/analytics/overview?preset=custom')
      .set(auth(admin.accessToken));
    expect(missingDates.status).toBe(400);

    const reversed = await request(app)
      .get('/api/v1/analytics/overview?preset=custom&from=2026-02-02&to=2026-02-01')
      .set(auth(admin.accessToken));
    expect(reversed.status).toBe(400);

    const invalidBranch = await request(app)
      .get('/api/v1/analytics/overview?preset=today&branchId=not-an-id')
      .set(auth(admin.accessToken));
    expect(invalidBranch.status).toBe(400);
  });

  it('exports bounded CSV reports without member PII and audits the export', async () => {
    const { admin, memberOne } = await seedAnalyticsData();

    const response = await request(app)
      .get('/api/v1/analytics/reports/payments.csv?preset=today')
      .set(auth(admin.accessToken))
      .buffer(true);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/csv/);
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.text).toContain('Amount (paise)');
    expect(response.text).toContain('150000');
    expect(response.text).toContain('50000');
    expect(response.text).not.toContain(memberOne.email);

    const subscriptions = await request(app)
      .get('/api/v1/analytics/reports/subscriptions.csv?preset=today')
      .set(auth(admin.accessToken))
      .buffer(true);
    expect(subscriptions.status).toBe(200);
    expect(subscriptions.text).toContain("'=HYPERLINK");
    expect(subscriptions.text).not.toContain('=HYPERLINK("http');

    const audit = await AuditLogModel.find({
      action: 'report.exported',
      actor: admin.userId,
    }).lean();
    expect(audit).toHaveLength(2);
    expect(audit.map((entry) => entry.metadata?.kind)).toEqual(
      expect.arrayContaining(['payments', 'subscriptions']),
    );
  });

  it('escapes formula prefixes in CSV cells', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('@command')).toBe("'@command");
    expect(sanitizeCsvCell('plain')).toBe('plain');
    expect(sanitizeCsvCell(150_000)).toBe('150000');
    expect(sanitizeCsvCell('a,b')).toBe('"a,b"');
  });
});
