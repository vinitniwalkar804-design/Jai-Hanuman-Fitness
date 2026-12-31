import type { BranchDocument } from '../models/branch.model.js';
import type { MemberDocument } from '../models/member.model.js';
import type { TrainerAssignmentDocument } from '../models/trainerAssignment.model.js';
import type { TrainerAvailabilityDocument } from '../models/trainerAvailability.model.js';
import type { TrainerProfileDocument } from '../models/trainerProfile.model.js';
import type { TrainingSessionDocument } from '../models/trainingSession.model.js';
import type { UserDocument } from '../models/user.model.js';

export interface PaginationView {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function paginationView(page: number, limit: number, total: number): PaginationView {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

export interface TrainingPersonView {
  id: string;
  fullName: string;
  email?: string;
}

function serializePerson(
  user: UserDocument | undefined,
  includeEmail = false,
): TrainingPersonView | null {
  if (!user) {
    return null;
  }
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    ...(includeEmail ? { email: user.email } : {}),
  };
}

export function serializeBranchView(branch: BranchDocument | undefined) {
  if (!branch) {
    return null;
  }
  return {
    id: branch._id.toString(),
    name: branch.name,
    slug: branch.slug,
    city: branch.city,
    isActive: branch.isActive,
  };
}

export function serializeTrainerCard(
  profile: TrainerProfileDocument,
  user: UserDocument | undefined,
  branches: BranchDocument[],
) {
  return {
    id: profile._id.toString(),
    user: serializePerson(user),
    bio: profile.bio ?? null,
    specializations: profile.specializations,
    experienceYears: profile.experienceYears ?? null,
    photoUrl: profile.photoUrl ?? null,
    branches: branches.map((branch) => serializeBranchView(branch)),
    isActive: profile.isActive,
  };
}

export function serializeAvailability(availability: TrainerAvailabilityDocument) {
  return {
    id: availability._id.toString(),
    trainerId: availability.trainer.toString(),
    timezone: availability.timezone,
    slotMinutes: availability.slotMinutes,
    bufferMinutes: availability.bufferMinutes,
    weeklySlots: availability.weeklySlots.map((slot) => ({
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      breakStart: slot.breakStart ?? null,
      breakEnd: slot.breakEnd ?? null,
    })),
    exceptions: availability.exceptions.map((exception) => ({
      dateKey: exception.dateKey,
      type: exception.type,
      reason: exception.reason ?? null,
      slots: exception.slots.map((slot) => ({
        startTime: slot.startTime,
        endTime: slot.endTime,
        breakStart: slot.breakStart ?? null,
        breakEnd: slot.breakEnd ?? null,
      })),
    })),
    updatedAt: availability.updatedAt.toISOString(),
  };
}

export function serializeAssignment(
  assignment: TrainerAssignmentDocument,
  relations: {
    member?: MemberDocument;
    memberUser?: UserDocument;
    trainer?: TrainerProfileDocument;
    trainerUser?: UserDocument;
    branch?: BranchDocument;
  } = {},
) {
  return {
    id: assignment._id.toString(),
    member: relations.member
      ? {
          id: relations.member._id.toString(),
          fullName: relations.memberUser?.fullName ?? null,
          email: relations.memberUser?.email ?? null,
          memberCode: relations.member.memberCode,
          status: relations.member.status,
        }
      : { id: assignment.member.toString() },
    trainer: relations.trainer
      ? serializeTrainerCard(relations.trainer, relations.trainerUser, [])
      : { id: assignment.trainer.toString() },
    branch: serializeBranchView(relations.branch),
    status: assignment.status,
    assignedBy: assignment.assignedBy.toString(),
    startedAt: assignment.startedAt.toISOString(),
    endedAt: assignment.endedAt?.toISOString() ?? null,
    endReason: assignment.endReason ?? null,
    notes: assignment.notes ?? null,
    createdAt: assignment.createdAt.toISOString(),
    updatedAt: assignment.updatedAt.toISOString(),
  };
}

export function serializeSession(
  session: TrainingSessionDocument,
  relations: {
    member?: MemberDocument;
    memberUser?: UserDocument;
    trainer?: TrainerProfileDocument;
    trainerUser?: UserDocument;
    branch?: BranchDocument;
  } = {},
) {
  return {
    id: session._id.toString(),
    member: relations.member
      ? {
          id: relations.member._id.toString(),
          fullName: relations.memberUser?.fullName ?? null,
          email: relations.memberUser?.email ?? null,
        }
      : { id: session.member.toString() },
    trainer: relations.trainer
      ? {
          id: relations.trainer._id.toString(),
          fullName: relations.trainerUser?.fullName ?? null,
          photoUrl: relations.trainer.photoUrl ?? null,
        }
      : { id: session.trainer.toString() },
    branch: serializeBranchView(relations.branch),
    assignmentId: session.assignment.toString(),
    dateKey: session.dateKey,
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    durationMinutes: session.durationMinutes,
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
    status: session.status,
    source: session.source,
    notes: session.notes ?? null,
    createdBy: session.createdBy.toString(),
    cancelledBy: session.cancelledBy?.toString() ?? null,
    cancellationReason: session.cancellationReason ?? null,
    rescheduleHistory: session.rescheduleHistory.map((entry) => ({
      fromDateKey: entry.fromDateKey,
      fromStartMinute: entry.fromStartMinute,
      fromEndMinute: entry.fromEndMinute,
      toDateKey: entry.toDateKey,
      toStartMinute: entry.toStartMinute,
      toEndMinute: entry.toEndMinute,
      reason: entry.reason ?? null,
      changedBy: entry.changedBy.toString(),
      changedAt: entry.changedAt.toISOString(),
    })),
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}
