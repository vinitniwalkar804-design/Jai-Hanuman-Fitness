import { HttpError } from '../middleware/errorHandler.js';
import {
  ACTIVE_TRAINING_SESSION_STATUSES,
  BranchModel,
  TrainerAvailabilityModel,
  TrainerProfileModel,
  type TrainerAvailabilityDocument,
  TrainingSessionModel,
  UserModel,
  type UserDocument,
} from '../models/index.js';
import { recordAuditEvent } from './audit.service.js';
import {
  assertTrainerActorAccess,
  getWeekdayForDateKey,
  loadActiveTrainer,
  minuteToTime,
  sessionInstant,
  timeToMinute,
  type TrainingActor,
} from './trainingAccess.service.js';
import {
  paginationView,
  serializeAvailability,
  serializeTrainerCard,
} from '../serializers/training.serializer.js';
import { addIstDays, istDateKey } from '../utils/date.util.js';
import { buildSearchFilter } from '../utils/search.js';
import type { RequestMeta } from '../utils/request.js';
import type {
  AvailabilityUpsertInput,
  TrainerPublicListQuery,
} from '../validators/training.validator.js';

const MAX_BOOKING_DAYS = 60;
const MIN_BOOKING_LEAD_MINUTES = 60;

export interface AvailableSlotView {
  startTime: string;
  endTime: string;
  startMinute: number;
  endMinute: number;
}

export interface TrainerSlotWindow {
  startMinute: number;
  endMinute: number;
}

async function getAvailabilityDoc(trainerId: string) {
  return TrainerAvailabilityModel.findOne({ trainer: trainerId });
}

export async function getTrainerAvailabilityForActor(actor: TrainingActor, trainerId: string) {
  await assertTrainerActorAccess(actor, trainerId);
  const availability = await getAvailabilityDoc(trainerId);
  return availability ? serializeAvailability(availability) : null;
}

export async function upsertTrainerAvailability(
  trainerId: string,
  input: AvailabilityUpsertInput,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  await assertTrainerActorAccess(actor, trainerId);
  await loadActiveTrainer(trainerId);

  const availability = await TrainerAvailabilityModel.findOneAndUpdate(
    { trainer: trainerId },
    {
      $set: {
        ...input,
        trainer: trainerId,
        updatedBy: actor.userId,
      },
    },
    { upsert: true, setDefaultsOnInsert: true, returnDocument: 'after' },
  );

  await recordAuditEvent({
    action: 'trainer.availability_updated',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainerAvailability',
    entityId: availability._id.toString(),
    meta,
    metadata: {
      trainerId,
      weeklySlotCount: availability.weeklySlots.length,
      exceptionCount: availability.exceptions.length,
    },
  });

  return serializeAvailability(availability);
}

function slotWindows(
  dateKey: string,
  availability: TrainerAvailabilityDocument,
): TrainerSlotWindow[] {
  const exception = availability.exceptions.find((entry) => entry.dateKey === dateKey);
  if (exception?.type === 'unavailable') {
    return [];
  }
  const day = getWeekdayForDateKey(dateKey);
  const activeWindows =
    exception?.type === 'custom'
      ? exception.slots
      : availability.weeklySlots.filter((slot) => slot.day === day);

  const windows: TrainerSlotWindow[] = [];
  for (const slot of activeWindows) {
    const start = timeToMinute(slot.startTime);
    const end = timeToMinute(slot.endTime);
    const breakStart = slot.breakStart ? timeToMinute(slot.breakStart) : null;
    const breakEnd = slot.breakEnd ? timeToMinute(slot.breakEnd) : null;

    if (breakStart !== null && breakEnd !== null) {
      windows.push({ startMinute: start, endMinute: breakStart });
      windows.push({ startMinute: breakEnd, endMinute: end });
    } else {
      windows.push({ startMinute: start, endMinute: end });
    }
  }
  return windows;
}

function buildCandidates(
  windows: TrainerSlotWindow[],
  stepMinutes: number,
  durationMinutes: number,
): AvailableSlotView[] {
  const candidates: AvailableSlotView[] = [];
  for (const window of windows) {
    for (
      let startMinute = window.startMinute;
      startMinute + durationMinutes <= window.endMinute;
      startMinute += stepMinutes
    ) {
      const endMinute = startMinute + durationMinutes;
      candidates.push({
        startMinute,
        endMinute,
        startTime: minuteToTime(startMinute),
        endTime: minuteToTime(endMinute),
      });
    }
  }
  return candidates;
}

function assertBookableDate(dateKey: string, startMinute: number, durationMinutes: number): void {
  const today = istDateKey();
  const maxDate = addIstDays(today, MAX_BOOKING_DAYS);
  if (dateKey < today) {
    throw new HttpError(400, 'Sessions cannot be booked in the past.', 'DATE_IN_PAST');
  }
  if (dateKey > maxDate) {
    throw new HttpError(
      400,
      `Sessions can only be booked up to ${MAX_BOOKING_DAYS} days ahead.`,
      'DATE_TOO_FAR',
    );
  }

  const start = sessionInstant(dateKey, startMinute);
  const leadMs = MIN_BOOKING_LEAD_MINUTES * 60_000;
  const minimumStart = new Date(Date.now() + leadMs);
  if (start.getTime() + durationMinutes * 60_000 <= Date.now()) {
    throw new HttpError(400, 'Session time has already passed.', 'TIME_IN_PAST');
  }
  if (start < minimumStart) {
    throw new HttpError(
      409,
      `Sessions require at least ${MIN_BOOKING_LEAD_MINUTES} minutes of advance notice.`,
      'INSUFFICIENT_LEAD_TIME',
    );
  }
}

export async function getAvailableSlots(
  trainerId: string,
  dateKey: string,
  durationMinutes: number,
  excludeSessionId?: string,
): Promise<AvailableSlotView[]> {
  await loadActiveTrainer(trainerId);
  const availability = await getAvailabilityDoc(trainerId);
  if (!availability) {
    return [];
  }

  const windows = slotWindows(dateKey, availability);
  const candidates = buildCandidates(windows, availability.slotMinutes, durationMinutes);
  if (candidates.length === 0) {
    return [];
  }

  const bufferMinutes = availability.bufferMinutes ?? 0;
  const candidateMinutes = new Set<number>();
  for (const candidate of candidates) {
    for (let minute = candidate.startMinute; minute < candidate.endMinute; minute += 1) {
      for (let offset = -bufferMinutes; offset <= bufferMinutes; offset += 1) {
        candidateMinutes.add(minute + offset);
      }
    }
  }

  const sessions = await TrainingSessionModel.find({
    trainer: trainerId,
    dateKey,
    status: { $in: ACTIVE_TRAINING_SESSION_STATUSES },
    busyMinutes: { $in: [...candidateMinutes] },
    ...(excludeSessionId ? { _id: { $ne: excludeSessionId } } : {}),
  }).select('busyMinutes');

  const takenMinutes = new Set<number>();
  for (const session of sessions) {
    for (const minute of session.busyMinutes) {
      for (let offset = -bufferMinutes; offset <= bufferMinutes; offset += 1) {
        takenMinutes.add(minute + offset);
      }
    }
  }
  return candidates.filter((candidate) => {
    for (let minute = candidate.startMinute; minute < candidate.endMinute; minute += 1) {
      if (takenMinutes.has(minute)) {
        return false;
      }
    }
    return true;
  });
}

export async function assertTrainerSlotAvailable(
  trainerId: string,
  dateKey: string,
  startMinute: number,
  durationMinutes: number,
  excludeSessionId?: string,
): Promise<void> {
  assertBookableDate(dateKey, startMinute, durationMinutes);
  const slots = await getAvailableSlots(trainerId, dateKey, durationMinutes, excludeSessionId);
  const match = slots.some(
    (slot) => slot.startMinute === startMinute && slot.endMinute === startMinute + durationMinutes,
  );
  if (!match) {
    throw new HttpError(
      409,
      'This trainer is not available for the selected slot.',
      'TRAINER_SLOT_UNAVAILABLE',
    );
  }
}

export async function listPublicTrainers(query: TrainerPublicListQuery) {
  const filter: Record<string, unknown> = { isActive: true };
  if (query.branchId) {
    filter.branches = query.branchId;
  }
  if (query.search) {
    const matchingUsers = await UserModel.find(
      buildSearchFilter<UserDocument>(['fullName'], query.search),
    )
      .select('_id')
      .limit(1_000);
    const conditions: Record<string, unknown>[] = [];
    const specializationFilter = buildSearchFilter<{ specializations: string[] }>(
      ['specializations'],
      query.search,
    );
    if (specializationFilter) {
      conditions.push(specializationFilter);
    }
    if (matchingUsers.length > 0) {
      conditions.push({ user: { $in: matchingUsers.map((user) => user._id) } });
    }
    if (conditions.length === 0) {
      return { items: [], pagination: paginationView(query.page, query.limit, 0) };
    }
    filter.$or = conditions;
  }

  const [profiles, total] = await Promise.all([
    TrainerProfileModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    TrainerProfileModel.countDocuments(filter),
  ]);
  const userIds = profiles.map((profile) => profile.user.toString());
  const branchIds = profiles.flatMap((profile) =>
    profile.branches.map((branch) => branch.toString()),
  );
  const [users, branches] = await Promise.all([
    UserModel.find({ _id: { $in: [...new Set(userIds)] } }),
    BranchModel.find({ _id: { $in: [...new Set(branchIds)] } }),
  ]);
  const userMap = new Map(users.map((user) => [user._id.toString(), user]));
  const branchMap = new Map(branches.map((branch) => [branch._id.toString(), branch]));

  return {
    items: profiles.map((profile) =>
      serializeTrainerCard(
        profile,
        userMap.get(profile.user.toString()),
        profile.branches
          .map((id) => branchMap.get(id.toString()))
          .filter((branch): branch is NonNullable<typeof branch> => branch !== undefined),
      ),
    ),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getPublicTrainer(trainerId: string) {
  const { profile, user, branches } = await loadActiveTrainer(trainerId);
  return serializeTrainerCard(profile, user, branches);
}
