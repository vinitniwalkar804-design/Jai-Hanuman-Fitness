import { Types, type QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  ACTIVE_TRAINING_SESSION_STATUSES,
  TrainingSessionModel,
  type TrainingSession,
  type TrainingSessionDocument,
  type TrainingSessionStatus,
  type NotificationType,
} from '../models/index.js';
import { recordAuditEvent } from './audit.service.js';
import { notifyUsers } from './notification.service.js';
import { assertActiveAssignment } from './trainerAssignment.service.js';
import { assertTrainerSlotAvailable } from './trainerAvailability.service.js';
import {
  assertMemberActorAccess,
  assertTrainerActorAccess,
  assertTrainerBranchAccess,
  getMemberByUser,
  getTrainerByUser,
  isAdminActor,
  isMemberActor,
  isTrainerActor,
  loadActiveTrainer,
  loadEligibleMember,
  minuteToTime,
  sessionInstant,
  type TrainingActor,
} from './trainingAccess.service.js';
import { loadTrainingRelations, relationsFor } from './trainingRelations.service.js';
import { paginationView, serializeSession } from '../serializers/training.serializer.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import type {
  ScheduleQuery,
  SessionCreateInput,
  SessionListQuery,
  SessionRescheduleInput,
  SessionStatusUpdateInput,
} from '../validators/training.validator.js';

const ALLOWED_TRANSITIONS: Record<
  TrainingSessionStatus,
  Partial<Record<TrainingSessionStatus, Array<'admin' | 'trainer' | 'member'>>>
> = {
  requested: {
    confirmed: ['admin', 'trainer'],
    cancelled: ['admin', 'trainer', 'member'],
  },
  confirmed: {
    completed: ['admin', 'trainer'],
    cancelled: ['admin', 'trainer', 'member'],
    missed: ['admin', 'trainer'],
  },
  completed: {},
  cancelled: {},
  missed: {},
};

const AUDIT_ACTIONS: Partial<
  Record<
    TrainingSessionStatus,
    | 'training.session_confirmed'
    | 'training.session_cancelled'
    | 'training.session_completed'
    | 'training.session_missed'
  >
> = {
  confirmed: 'training.session_confirmed',
  cancelled: 'training.session_cancelled',
  completed: 'training.session_completed',
  missed: 'training.session_missed',
};

function busyMinutesFor(startMinute: number, durationMinutes: number): number[] {
  const minutes: number[] = [];
  for (let minute = startMinute; minute < startMinute + durationMinutes; minute += 1) {
    minutes.push(minute);
  }
  return minutes;
}

async function getSession(id: string): Promise<TrainingSessionDocument> {
  const session = await TrainingSessionModel.findById(id);
  if (!session) {
    throw new HttpError(404, 'Training session not found.', 'SESSION_NOT_FOUND');
  }
  return session;
}

async function serializeWithRelations(session: TrainingSessionDocument) {
  const relations = await loadTrainingRelations([session]);
  return serializeSession(session, relationsFor(session, relations));
}

async function getSessionUserIds(session: TrainingSessionDocument) {
  const relations = await loadTrainingRelations([session]);
  const related = relationsFor(session, relations);
  return {
    memberUserId: related.memberUser?._id.toString(),
    trainerUserId: related.trainerUser?._id.toString(),
    memberName: related.memberUser?.fullName ?? 'A member',
    trainerName: related.trainerUser?.fullName ?? 'Your trainer',
  };
}

async function notifySessionUser(options: {
  userId?: string;
  type: NotificationType;
  title: string;
  body: string;
  dedupeKey: string;
  sessionId: string;
  actionUrl?: string;
}): Promise<void> {
  if (!options.userId) {
    return;
  }
  await notifyUsers({
    userIds: [options.userId],
    type: options.type,
    category: 'training',
    title: options.title,
    body: options.body,
    dedupeKey: options.dedupeKey,
    entityType: 'TrainingSession',
    entityId: options.sessionId,
    actionUrl: options.actionUrl ?? '/training',
    metadata: { sessionId: options.sessionId },
    emailSubject: options.title,
    emailText: `${options.body} Sign in to view the details.`,
  });
}

async function assertSessionAccess(actor: TrainingActor, session: TrainingSessionDocument) {
  if (isAdminActor(actor)) {
    return;
  }
  if (isTrainerActor(actor)) {
    const profile = await assertTrainerActorAccess(actor, session.trainer.toString());
    if (profile._id.toString() !== session.trainer.toString()) {
      throw new HttpError(403, 'Trainers may only access their own sessions.', 'FORBIDDEN');
    }
    return;
  }
  if (isMemberActor(actor)) {
    const member = await assertMemberActorAccess(actor, session.member.toString());
    if (member._id.toString() !== session.member.toString()) {
      throw new HttpError(403, 'Members may only access their own sessions.', 'FORBIDDEN');
    }
    return;
  }
  throw new HttpError(403, 'You do not have permission to access training sessions.', 'FORBIDDEN');
}

async function resolveMemberId(input: SessionCreateInput, actor: TrainingActor): Promise<string> {
  if (isMemberActor(actor)) {
    const member = await getMemberByUser(actor.userId);
    if (input.memberId && input.memberId !== member._id.toString()) {
      throw new HttpError(403, 'Members may only request sessions for themselves.', 'FORBIDDEN');
    }
    return member._id.toString();
  }

  if (!input.memberId) {
    throw new HttpError(400, 'memberId is required for staff-created sessions.', 'MEMBER_REQUIRED');
  }
  return input.memberId;
}

export async function createSession(
  input: SessionCreateInput,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  const memberId = await resolveMemberId(input, actor);
  const { profile: trainer } = await loadActiveTrainer(input.trainerId);

  if (isTrainerActor(actor)) {
    const ownProfile = await getTrainerByUser(actor.userId);
    if (ownProfile._id.toString() !== trainer._id.toString()) {
      throw new HttpError(403, 'Trainers may only create sessions for themselves.', 'FORBIDDEN');
    }
  }

  await assertTrainerBranchAccess(trainer, input.branchId);
  await loadEligibleMember(memberId, input.branchId);
  const assignment = await assertActiveAssignment(memberId, input.trainerId);
  await assertTrainerSlotAvailable(
    input.trainerId,
    input.dateKey,
    input.startMinute,
    input.durationMinutes,
  );

  const status: TrainingSessionStatus = isMemberActor(actor) ? 'requested' : 'confirmed';
  const endMinute = input.startMinute + input.durationMinutes;
  let session: TrainingSessionDocument;
  try {
    session = await TrainingSessionModel.create({
      member: memberId,
      trainer: input.trainerId,
      branch: input.branchId,
      assignment: assignment._id,
      dateKey: input.dateKey,
      startMinute: input.startMinute,
      endMinute,
      durationMinutes: input.durationMinutes,
      startsAt: sessionInstant(input.dateKey, input.startMinute),
      endsAt: sessionInstant(input.dateKey, endMinute),
      status,
      source: isMemberActor(actor) ? 'member_request' : 'staff_created',
      notes: input.notes,
      createdBy: new Types.ObjectId(actor.userId),
      busyMinutes: busyMinutesFor(input.startMinute, input.durationMinutes),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, 'The selected training slot is already booked.', 'SESSION_CONFLICT');
    }
    throw error;
  }

  await recordAuditEvent({
    action: isMemberActor(actor) ? 'training.session_requested' : 'training.session_created',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainingSession',
    entityId: session._id.toString(),
    meta,
    metadata: {
      memberId,
      trainerId: input.trainerId,
      branchId: input.branchId,
      dateKey: input.dateKey,
      startMinute: input.startMinute,
      status,
    },
  });

  const participants = await getSessionUserIds(session);
  const when = `${session.dateKey} at ${minuteToTime(session.startMinute)}`;
  const sessionId = session._id.toString();
  if (status === 'requested') {
    await notifySessionUser({
      userId: participants.trainerUserId,
      type: 'training.session_requested',
      title: 'New training session request',
      body: `${participants.memberName} requested a session for ${when}.`,
      dedupeKey: `training.session_requested:${sessionId}:${session.createdAt.toISOString()}`,
      sessionId,
      actionUrl: '/trainer',
    });
  } else {
    await notifySessionUser({
      userId: participants.memberUserId,
      type: 'training.session_confirmed',
      title: 'Training session confirmed',
      body: `${participants.trainerName} scheduled a session for ${when}.`,
      dedupeKey: `training.session_confirmed:${sessionId}:${session.createdAt.toISOString()}`,
      sessionId,
      actionUrl: '/training',
    });
  }

  return serializeWithRelations(session);
}

export async function listSessions(query: SessionListQuery, actor: TrainingActor) {
  const filter: QueryFilter<TrainingSession> = {};

  if (isAdminActor(actor)) {
    if (query.status) filter.status = query.status;
    if (query.trainerId) filter.trainer = query.trainerId;
    if (query.memberId) filter.member = query.memberId;
    if (query.branchId) filter.branch = query.branchId;
  } else if (isTrainerActor(actor)) {
    const profile = await getTrainerByUser(actor.userId);
    if (query.trainerId && query.trainerId !== profile._id.toString()) {
      throw new HttpError(403, 'Trainers may only view their own sessions.', 'FORBIDDEN');
    }
    filter.trainer = profile._id;
    if (query.status) filter.status = query.status;
    if (query.memberId) filter.member = query.memberId;
  } else {
    const member = await getMemberByUser(actor.userId);
    if (query.memberId && query.memberId !== member._id.toString()) {
      throw new HttpError(403, 'Members may only view their own sessions.', 'FORBIDDEN');
    }
    filter.member = member._id;
    if (query.status) filter.status = query.status;
  }

  if (query.dateKey) {
    filter.dateKey = query.dateKey;
  } else if (query.fromDateKey || query.toDateKey) {
    const dateFilter: Record<string, string> = {};
    if (query.fromDateKey) dateFilter.$gte = query.fromDateKey;
    if (query.toDateKey) dateFilter.$lte = query.toDateKey;
    filter.dateKey = dateFilter;
  }
  if (query.branchId && !isAdminActor(actor)) {
    filter.branch = query.branchId;
  }

  const [sessions, total] = await Promise.all([
    TrainingSessionModel.find(filter)
      .sort({ dateKey: 1, startMinute: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    TrainingSessionModel.countDocuments(filter),
  ]);
  const relations = await loadTrainingRelations(sessions);

  return {
    items: sessions.map((session) => serializeSession(session, relationsFor(session, relations))),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getSessionForActor(id: string, actor: TrainingActor) {
  const session = await getSession(id);
  await assertSessionAccess(actor, session);
  return serializeWithRelations(session);
}

export async function updateSessionStatus(
  id: string,
  input: SessionStatusUpdateInput,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  let session = await getSession(id);
  await assertSessionAccess(actor, session);

  const allowed = ALLOWED_TRANSITIONS[session.status]?.[input.status];
  if (!allowed?.includes(actor.role)) {
    throw new HttpError(
      409,
      `Sessions cannot move from ${session.status} to ${input.status}.`,
      'INVALID_SESSION_TRANSITION',
    );
  }

  const previousStatus = session.status;
  const closedStatus =
    input.status === 'cancelled' || input.status === 'completed' || input.status === 'missed';
  const update: Record<string, unknown> = { status: input.status };
  if (input.status === 'cancelled') {
    update.cancelledBy = new Types.ObjectId(actor.userId);
    update.cancellationReason = input.reason;
  }
  const operation: Record<string, unknown> = { $set: update };
  if (closedStatus) {
    operation.$unset = { busyMinutes: 1 };
  }

  const updated = await TrainingSessionModel.findOneAndUpdate(
    { _id: session._id, status: previousStatus },
    operation,
    { returnDocument: 'after' },
  );
  if (!updated) {
    throw new HttpError(
      409,
      'This session changed while the request was processing. Please retry.',
      'SESSION_CONFLICT',
    );
  }
  session = updated;

  const action = AUDIT_ACTIONS[input.status];
  if (action) {
    await recordAuditEvent({
      action,
      outcome: 'success',
      actorId: actor.userId,
      actorRole: actor.role,
      entityType: 'TrainingSession',
      entityId: session._id.toString(),
      meta,
      metadata: {
        memberId: session.member.toString(),
        trainerId: session.trainer.toString(),
        previousStatus,
        status: input.status,
        reason: input.reason ?? null,
      },
    });
  }

  const sessionId = session._id.toString();
  const participants = await getSessionUserIds(session);
  const when = `${session.dateKey} at ${minuteToTime(session.startMinute)}`;
  if (input.status === 'confirmed') {
    await notifySessionUser({
      userId: participants.memberUserId,
      type: 'training.session_confirmed',
      title: 'Training session confirmed',
      body: `Your session with ${participants.trainerName} is confirmed for ${when}.`,
      dedupeKey: `training.session_confirmed:${sessionId}:${session.updatedAt.toISOString()}`,
      sessionId,
      actionUrl: '/training',
    });
  } else if (input.status === 'cancelled') {
    await notifySessionUser({
      userId: isMemberActor(actor) ? participants.trainerUserId : participants.memberUserId,
      type: 'training.session_cancelled',
      title: 'Training session cancelled',
      body: `The session scheduled for ${when} was cancelled.`,
      dedupeKey: `training.session_cancelled:${sessionId}:${session.updatedAt.toISOString()}`,
      sessionId,
      actionUrl: isMemberActor(actor) ? '/trainer' : '/training',
    });
  }

  return serializeWithRelations(session);
}

export async function rescheduleSession(
  id: string,
  input: SessionRescheduleInput,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  let session = await getSession(id);
  await assertSessionAccess(actor, session);

  if (!ACTIVE_TRAINING_SESSION_STATUSES.includes(session.status)) {
    throw new HttpError(409, 'Only active sessions can be rescheduled.', 'SESSION_NOT_ACTIVE');
  }

  await loadEligibleMember(session.member.toString(), session.branch.toString());
  await assertActiveAssignment(session.member.toString(), session.trainer.toString());

  const previousStatus = session.status;
  await assertTrainerSlotAvailable(
    session.trainer.toString(),
    input.dateKey,
    input.startMinute,
    session.durationMinutes,
    session._id.toString(),
  );

  const update: Record<string, unknown> = {
    dateKey: input.dateKey,
    startMinute: input.startMinute,
    endMinute: input.startMinute + session.durationMinutes,
    startsAt: sessionInstant(input.dateKey, input.startMinute),
    endsAt: sessionInstant(input.dateKey, input.startMinute + session.durationMinutes),
    busyMinutes: busyMinutesFor(input.startMinute, session.durationMinutes),
  };
  if (isMemberActor(actor)) {
    update.status = 'requested';
  }

  try {
    const updated = await TrainingSessionModel.findOneAndUpdate(
      {
        _id: session._id,
        status: previousStatus,
        dateKey: session.dateKey,
        startMinute: session.startMinute,
      },
      {
        $set: update,
        $push: {
          rescheduleHistory: {
            fromDateKey: session.dateKey,
            fromStartMinute: session.startMinute,
            fromEndMinute: session.endMinute,
            toDateKey: input.dateKey,
            toStartMinute: input.startMinute,
            toEndMinute: input.startMinute + session.durationMinutes,
            reason: input.reason,
            changedBy: new Types.ObjectId(actor.userId),
            changedAt: new Date(),
          },
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new HttpError(
        409,
        'This session changed while the request was processing. Please retry.',
        'SESSION_CONFLICT',
      );
    }
    session = updated;
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, 'The selected training slot is already booked.', 'SESSION_CONFLICT');
    }
    throw error;
  }

  await recordAuditEvent({
    action: 'training.session_rescheduled',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainingSession',
    entityId: session._id.toString(),
    meta,
    metadata: {
      memberId: session.member.toString(),
      trainerId: session.trainer.toString(),
      previousStatus,
      status: session.status,
      dateKey: input.dateKey,
      startMinute: input.startMinute,
    },
  });

  const participants = await getSessionUserIds(session);
  const sessionId = session._id.toString();
  await notifySessionUser({
    userId: isMemberActor(actor) ? participants.trainerUserId : participants.memberUserId,
    type: 'training.session_rescheduled',
    title: 'Training session rescheduled',
    body: `The session was moved to ${session.dateKey} at ${minuteToTime(session.startMinute)}.`,
    dedupeKey: `training.session_rescheduled:${sessionId}:${session.updatedAt.toISOString()}`,
    sessionId,
    actionUrl: isMemberActor(actor) ? '/trainer' : '/training',
  });

  return serializeWithRelations(session);
}

export async function getSchedule(query: ScheduleQuery, actor: TrainingActor) {
  const filter: QueryFilter<TrainingSession> = {};

  if (isAdminActor(actor)) {
    if (query.trainerId) filter.trainer = query.trainerId;
    if (query.branchId) filter.branch = query.branchId;
  } else if (isTrainerActor(actor)) {
    const profile = await getTrainerByUser(actor.userId);
    if (query.trainerId && query.trainerId !== profile._id.toString()) {
      throw new HttpError(403, 'Trainers may only view their own schedule.', 'FORBIDDEN');
    }
    filter.trainer = profile._id;
  } else {
    throw new HttpError(403, 'Only staff can view the scheduling board.', 'FORBIDDEN');
  }

  if (query.dateKey) {
    filter.dateKey = query.dateKey;
  } else if (query.fromDateKey || query.toDateKey) {
    const dateFilter: Record<string, string> = {};
    if (query.fromDateKey) dateFilter.$gte = query.fromDateKey;
    if (query.toDateKey) dateFilter.$lte = query.toDateKey;
    filter.dateKey = dateFilter;
  }

  const sessions = await TrainingSessionModel.find(filter)
    .sort({ dateKey: 1, startMinute: 1 })
    .limit(500);
  const relations = await loadTrainingRelations(sessions);

  return {
    items: sessions.map((session) => serializeSession(session, relationsFor(session, relations))),
    total: sessions.length,
  };
}
