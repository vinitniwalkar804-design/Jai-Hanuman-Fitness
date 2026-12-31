import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import {
  AuditLogModel,
  MembershipPlanModel,
  SubscriptionModel,
  TrainingSessionModel,
  UserModel,
  type UserRole,
} from '../../src/models/index.js';
import { clearMockOutbox, getMockOutbox } from '../../src/services/mail/index.js';
import { getWeekdayForDateKey } from '../../src/services/trainingAccess.service.js';
import { addIstDays, istDateKey } from '../../src/utils/date.util.js';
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

async function createAccount(role: UserRole) {
  const email = nextEmail(role);
  const registration = await request(app)
    .post('/api/v1/auth/register')
    .send({
      fullName: `${role} training account`,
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

function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function createBranch(adminToken: string) {
  const response = await request(app)
    .post('/api/v1/branches')
    .set(auth(adminToken))
    .send({
      name: `Training Branch ${sequence}`,
      addressLine1: '12 Main Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
    });
  expect(response.status).toBe(201);
  return response.body.data.branch.id as string;
}

async function createMemberWithSubscription(
  admin: { accessToken: string; userId: string },
  branchId: string,
) {
  const account = await createAccount('member');
  const member = await request(app)
    .post('/api/v1/members')
    .set(auth(admin.accessToken))
    .send({ userId: account.userId, branchId });
  expect(member.status).toBe(201);
  const memberId = member.body.data.member.id as string;

  const plan = await MembershipPlanModel.create({
    name: `Training Plan ${sequence}`,
    slug: `training-plan-${sequence}`,
    description: 'A membership plan for trainer scheduling tests.',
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

async function setWeeklyAvailability(trainerId: string, adminToken: string, dateKey: string) {
  const response = await request(app)
    .put(`/api/v1/training/availability/${trainerId}`)
    .set(auth(adminToken))
    .send({
      slotMinutes: 60,
      bufferMinutes: 0,
      weeklySlots: [
        {
          day: getWeekdayForDateKey(dateKey),
          startTime: '09:00',
          endTime: '13:00',
        },
      ],
      exceptions: [],
    });
  expect(response.status).toBe(200);
  return response.body.data.availability;
}

describe('trainer management and scheduling', () => {
  it('lets members book an assigned trainer and lets staff manage the session lifecycle', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 3);

    const availability = await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);
    expect(availability.weeklySlots[0]).toMatchObject({ startTime: '09:00', endTime: '13:00' });

    const assignment = await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    expect(assignment.status).toBe(201);
    expect(assignment.body.data.assignment).toMatchObject({ status: 'active' });

    const trainers = await request(app)
      .get(`/api/v1/training/trainers?branchId=${branchId}`)
      .set(auth(member.accessToken));
    expect(trainers.status).toBe(200);
    expect(trainers.body.data.items).toHaveLength(1);

    const slots = await request(app)
      .get(`/api/v1/training/availability/${trainer.trainerId}/slots`)
      .query({ dateKey, durationMinutes: 60 })
      .set(auth(member.accessToken));
    expect(slots.status).toBe(200);
    expect(slots.body.data.slots).toHaveLength(4);

    const session = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(member.accessToken))
      .send({
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
        notes: 'Please focus on squats.',
      });
    expect(session.status).toBe(201);
    expect(session.body.data.session).toMatchObject({
      status: 'requested',
      source: 'member_request',
      startMinute: 600,
      endMinute: 660,
    });
    const sessionId = session.body.data.session.id as string;

    const conflicting = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(member.accessToken))
      .send({
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 630,
        durationMinutes: 60,
      });
    expect(conflicting.status).toBe(409);

    const confirmed = await request(app)
      .patch(`/api/v1/training/sessions/${sessionId}/status`)
      .set(auth(trainer.accessToken))
      .send({ status: 'confirmed' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.session.status).toBe('confirmed');

    const schedule = await request(app)
      .get(`/api/v1/training/schedule?dateKey=${dateKey}`)
      .set(auth(trainer.accessToken));
    expect(schedule.status).toBe(200);
    expect(schedule.body.data.items).toHaveLength(1);
    expect(schedule.body.data.items[0]).toMatchObject({ id: sessionId, status: 'confirmed' });

    const cancelled = await request(app)
      .patch(`/api/v1/training/sessions/${sessionId}/status`)
      .set(auth(trainer.accessToken))
      .send({ status: 'cancelled', reason: 'Trainer unavailable' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.session.status).toBe('cancelled');

    const reopenedSlots = await request(app)
      .get(`/api/v1/training/availability/${trainer.trainerId}/slots`)
      .query({ dateKey, durationMinutes: 60 })
      .set(auth(member.accessToken));
    expect(reopenedSlots.body.data.slots).toHaveLength(4);

    expect(await AuditLogModel.countDocuments({ action: 'training.session_confirmed' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'training.session_cancelled' })).toBe(1);
  });

  it('blocks booking without an active trainer assignment and blocks members from managing availability', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 4);

    await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);

    const forbidden = await request(app)
      .put(`/api/v1/training/availability/${trainer.trainerId}`)
      .set(auth(member.accessToken))
      .send({ slotMinutes: 60, weeklySlots: [], exceptions: [] });
    expect(forbidden.status).toBe(403);

    const withoutAssignment = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(member.accessToken))
      .send({
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(withoutAssignment.status).toBe(409);
    expect(withoutAssignment.body.error.code).toBe('NO_ACTIVE_ASSIGNMENT');
  });

  it('rejects overlapping sessions with a unique slot reservation index', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 5);

    await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);

    const first = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: member.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(first.status).toBe(201);

    const memberTwo = await createMemberWithSubscription(admin, branchId);
    await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: memberTwo.memberId, trainerId: trainer.trainerId, branchId });

    const second = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: memberTwo.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('TRAINER_SLOT_UNAVAILABLE');
  });

  it('closes multiple sessions for one trainer and date without index conflicts and reuses released slots', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const memberOne = await createMemberWithSubscription(admin, branchId);
    const memberTwo = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 9);

    for (const member of [memberOne, memberTwo]) {
      const assignment = await request(app)
        .post('/api/v1/training/assignments')
        .set(auth(admin.accessToken))
        .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
      expect(assignment.status).toBe(201);
    }
    await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);

    const createSession = async (memberId: string, startMinute: number) => {
      const response = await request(app)
        .post('/api/v1/training/sessions')
        .set(auth(admin.accessToken))
        .send({
          memberId,
          trainerId: trainer.trainerId,
          branchId,
          dateKey,
          startMinute,
          durationMinutes: 60,
        });
      expect(response.status).toBe(201);
      return response.body.data.session.id as string;
    };

    const firstId = await createSession(memberOne.memberId, 600);
    const secondId = await createSession(memberTwo.memberId, 660);

    const close = (id: string) =>
      request(app)
        .patch(`/api/v1/training/sessions/${id}/status`)
        .set(auth(admin.accessToken))
        .send({ status: 'completed' });

    const firstClosed = await close(firstId);
    expect(firstClosed.status).toBe(200);
    const secondClosed = await close(secondId);
    expect(secondClosed.status).toBe(200);

    const stored = await TrainingSessionModel.find({ _id: { $in: [firstId, secondId] } });
    expect(stored).toHaveLength(2);
    expect(
      stored.every((session) => session.status === 'completed' && session.busyMinutes.length === 0),
    ).toBe(true);

    const slots = await request(app)
      .get(`/api/v1/training/availability/${trainer.trainerId}/slots`)
      .query({ dateKey, durationMinutes: 60 })
      .set(auth(admin.accessToken));
    expect(slots.status).toBe(200);
    expect(slots.body.data.slots.map((slot: { startMinute: number }) => slot.startMinute)).toEqual(
      expect.arrayContaining([600, 660]),
    );

    await createSession(memberOne.memberId, 600);

    const overlapping = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: memberTwo.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 630,
        durationMinutes: 60,
      });
    expect(overlapping.status).toBe(409);

    const nonOverlapping = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: memberTwo.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 720,
        durationMinutes: 60,
      });
    expect(nonOverlapping.status).toBe(201);

    const reopen = await request(app)
      .patch(`/api/v1/training/sessions/${firstId}/status`)
      .set(auth(admin.accessToken))
      .send({ status: 'confirmed' });
    expect(reopen.status).toBe(409);
    expect(reopen.body.error.code).toBe('INVALID_SESSION_TRANSITION');
  });

  it('reschedules a session, releases the old slot, and records the change history', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 6);

    await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);

    const session = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(member.accessToken))
      .send({
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(session.status).toBe(201);
    const sessionId = session.body.data.session.id as string;

    const rescheduled = await request(app)
      .post(`/api/v1/training/sessions/${sessionId}/reschedule`)
      .set(auth(member.accessToken))
      .send({ dateKey, startMinute: 660, reason: 'Better after work' });
    expect(rescheduled.status).toBe(200);
    expect(rescheduled.body.data.session).toMatchObject({
      status: 'requested',
      startMinute: 660,
      endMinute: 720,
    });
    expect(rescheduled.body.data.session.rescheduleHistory).toHaveLength(1);

    const originalSlot = await request(app)
      .get(`/api/v1/training/availability/${trainer.trainerId}/slots`)
      .query({ dateKey, durationMinutes: 60 })
      .set(auth(member.accessToken));
    expect(
      originalSlot.body.data.slots.map((slot: { startMinute: number }) => slot.startMinute),
    ).toContain(600);
    expect(
      originalSlot.body.data.slots.map((slot: { startMinute: number }) => slot.startMinute),
    ).not.toContain(660);

    expect(await AuditLogModel.countDocuments({ action: 'training.session_rescheduled' })).toBe(1);
  });

  it('cancels active sessions and releases trainer slots when an assignment ends', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 7);

    const assignment = await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    expect(assignment.status).toBe(201);
    const assignmentId = assignment.body.data.assignment.id as string;

    await setWeeklyAvailability(trainer.trainerId, admin.accessToken, dateKey);
    const session = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(member.accessToken))
      .send({
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(session.status).toBe(201);
    const sessionId = session.body.data.session.id as string;

    const ended = await request(app)
      .patch(`/api/v1/training/assignments/${assignmentId}/end`)
      .set(auth(admin.accessToken))
      .send({ reason: 'Membership ended' });
    expect(ended.status).toBe(200);

    const stored = await TrainingSessionModel.findById(sessionId);
    expect(stored?.status).toBe('cancelled');
    expect(stored?.busyMinutes).toEqual([]);

    const slots = await request(app)
      .get(`/api/v1/training/availability/${trainer.trainerId}/slots`)
      .query({ dateKey, durationMinutes: 60 })
      .set(auth(admin.accessToken));
    expect(slots.status).toBe(200);
    expect(
      slots.body.data.slots.map((slot: { startMinute: number }) => slot.startMinute),
    ).toContain(600);
  });

  it('honours trainer buffer minutes when offering and reserving slots', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const secondMember = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const dateKey = addIstDays(istDateKey(), 8);

    await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: secondMember.memberId, trainerId: trainer.trainerId, branchId });

    const availability = await request(app)
      .put(`/api/v1/training/availability/${trainer.trainerId}`)
      .set(auth(admin.accessToken))
      .send({
        slotMinutes: 30,
        bufferMinutes: 30,
        weeklySlots: [
          {
            day: getWeekdayForDateKey(dateKey),
            startTime: '09:00',
            endTime: '13:00',
          },
        ],
        exceptions: [],
      });
    expect(availability.status).toBe(200);

    const first = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: member.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 600,
        durationMinutes: 60,
      });
    expect(first.status).toBe(201);

    const bufferedBooking = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: secondMember.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 660,
        durationMinutes: 30,
      });
    expect(bufferedBooking.status).toBe(409);
    expect(bufferedBooking.body.error.code).toBe('TRAINER_SLOT_UNAVAILABLE');

    const afterBuffer = await request(app)
      .post('/api/v1/training/sessions')
      .set(auth(admin.accessToken))
      .send({
        memberId: secondMember.memberId,
        trainerId: trainer.trainerId,
        branchId,
        dateKey,
        startMinute: 690,
        durationMinutes: 30,
      });
    expect(afterBuffer.status).toBe(201);
  });

  it('limits assignment history to the member, the assigned trainer, and admins', async () => {
    const admin = await createAccount('admin');
    const branchId = await createBranch(admin.accessToken);
    const member = await createMemberWithSubscription(admin, branchId);
    const trainer = await createTrainer(admin.accessToken, branchId);
    const otherTrainer = await createTrainer(admin.accessToken, branchId);

    const assignment = await request(app)
      .post('/api/v1/training/assignments')
      .set(auth(admin.accessToken))
      .send({ memberId: member.memberId, trainerId: trainer.trainerId, branchId });
    expect(assignment.status).toBe(201);

    const owner = await request(app)
      .get(`/api/v1/training/assignments/history/${member.memberId}`)
      .set(auth(member.accessToken));
    expect(owner.status).toBe(200);
    expect(owner.body.data.assignments).toHaveLength(1);

    const assignedTrainer = await request(app)
      .get(`/api/v1/training/assignments/history/${member.memberId}`)
      .set(auth(trainer.accessToken));
    expect(assignedTrainer.status).toBe(200);

    const unrelatedTrainer = await request(app)
      .get(`/api/v1/training/assignments/history/${member.memberId}`)
      .set(auth(otherTrainer.accessToken));
    expect(unrelatedTrainer.status).toBe(403);
    expect(unrelatedTrainer.body.error.code).toBe('FORBIDDEN');
  });
});
