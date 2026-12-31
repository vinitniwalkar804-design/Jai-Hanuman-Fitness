import { Types, type QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  ACTIVE_TRAINING_SESSION_STATUSES,
  ConversationModel,
  TrainingSessionModel,
  TrainerAssignmentModel,
  type TrainerAssignment,
  type TrainerAssignmentDocument,
} from '../models/index.js';
import { recordAuditEvent } from './audit.service.js';
import { notifyUsers } from './notification.service.js';
import {
  assertMemberActorAccess,
  assertTrainerActorAccess,
  assertTrainerBranchAccess,
  getMemberByUser,
  getTrainerByUser,
  isAdminActor,
  isTrainerActor,
  loadActiveTrainer,
  loadEligibleMember,
  type TrainingActor,
} from './trainingAccess.service.js';
import { loadTrainingRelations, relationsFor } from './trainingRelations.service.js';
import { paginationView, serializeAssignment } from '../serializers/training.serializer.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import type {
  AssignmentCreateInput,
  AssignmentListQuery,
} from '../validators/training.validator.js';

async function getAssignment(id: string): Promise<TrainerAssignmentDocument> {
  const assignment = await TrainerAssignmentModel.findById(id);
  if (!assignment) {
    throw new HttpError(404, 'Trainer assignment not found.', 'ASSIGNMENT_NOT_FOUND');
  }
  return assignment;
}

async function serializeWithRelations(assignment: TrainerAssignmentDocument) {
  const relations = await loadTrainingRelations([assignment]);
  return serializeAssignment(assignment, relationsFor(assignment, relations));
}

async function notifyAssignmentParties(
  assignment: TrainerAssignmentDocument,
  type: 'training.assignment_created' | 'training.assignment_ended',
  actionUrl: string,
): Promise<void> {
  const relations = await loadTrainingRelations([assignment]);
  const related = relationsFor(assignment, relations);
  const memberName = related.memberUser?.fullName ?? 'A member';
  const trainerName = related.trainerUser?.fullName ?? 'Your trainer';
  const isCreated = type === 'training.assignment_created';
  const title = isCreated
    ? 'Your trainer assignment is ready'
    : 'Your trainer assignment has ended';
  const body = isCreated
    ? `You have been assigned to ${trainerName}.`
    : `Your assignment with ${trainerName} has ended.`;
  const dedupeKey = `${type}:${assignment._id.toString()}`;
  const trainerBody = isCreated
    ? `You have been assigned to ${memberName}.`
    : `Your assignment with ${memberName} has ended.`;

  if (related.memberUser) {
    await notifyUsers({
      userIds: [related.memberUser._id.toString()],
      type,
      category: 'training',
      title,
      body,
      dedupeKey: `${dedupeKey}:member`,
      entityType: 'TrainerAssignment',
      entityId: assignment._id.toString(),
      actionUrl,
      metadata: { assignmentId: assignment._id.toString() },
      emailSubject: title,
      emailText: `${body} Sign in to view the details.`,
    });
  }
  if (related.trainerUser) {
    await notifyUsers({
      userIds: [related.trainerUser._id.toString()],
      type,
      category: 'training',
      title,
      body: trainerBody,
      dedupeKey: `${dedupeKey}:trainer`,
      entityType: 'TrainerAssignment',
      entityId: assignment._id.toString(),
      actionUrl,
      metadata: { assignmentId: assignment._id.toString() },
      emailSubject: title,
      emailText: `${trainerBody} Sign in to view the details.`,
    });
  }
}

export async function createAssignment(
  input: AssignmentCreateInput,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  if (!isAdminActor(actor)) {
    throw new HttpError(403, 'Only administrators can manage trainer assignments.', 'FORBIDDEN');
  }

  const { profile: trainer } = await loadActiveTrainer(input.trainerId);
  await assertTrainerBranchAccess(trainer, input.branchId);
  await loadEligibleMember(input.memberId, input.branchId);

  if (await TrainerAssignmentModel.exists({ member: input.memberId, status: 'active' })) {
    throw new HttpError(
      409,
      'This member already has an active trainer assignment.',
      'ASSIGNMENT_ALREADY_ACTIVE',
    );
  }

  let assignment: TrainerAssignmentDocument;
  try {
    assignment = await TrainerAssignmentModel.create({
      member: input.memberId,
      trainer: input.trainerId,
      branch: input.branchId,
      assignedBy: actor.userId,
      notes: input.notes,
      status: 'active',
      startedAt: new Date(),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(
        409,
        'This member already has an active trainer assignment.',
        'ASSIGNMENT_ALREADY_ACTIVE',
      );
    }
    throw error;
  }

  await recordAuditEvent({
    action: 'training.assignment_created',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainerAssignment',
    entityId: assignment._id.toString(),
    meta,
    metadata: {
      memberId: assignment.member.toString(),
      trainerId: assignment.trainer.toString(),
      branchId: assignment.branch.toString(),
    },
  });

  await notifyAssignmentParties(assignment, 'training.assignment_created', '/training');

  return serializeWithRelations(assignment);
}

export async function endAssignment(
  id: string,
  reason: string | undefined,
  actor: TrainingActor,
  meta: RequestMeta,
) {
  const assignment = await getAssignment(id);
  if (assignment.status !== 'active') {
    throw new HttpError(409, 'This assignment has already ended.', 'ASSIGNMENT_NOT_ACTIVE');
  }

  if (isTrainerActor(actor)) {
    const ownProfile = await getTrainerByUser(actor.userId);
    if (ownProfile._id.toString() !== assignment.trainer.toString()) {
      throw new HttpError(403, 'Trainers may only end their own assignments.', 'FORBIDDEN');
    }
  } else if (!isAdminActor(actor)) {
    throw new HttpError(403, 'You do not have permission to end assignments.', 'FORBIDDEN');
  }

  assignment.status = 'ended';
  assignment.endedAt = new Date();
  assignment.endReason = reason;
  await assignment.save();

  await ConversationModel.updateMany(
    { assignment: assignment._id, status: 'active' },
    { $set: { status: 'archived' } },
  );

  const cancelledSessions = await TrainingSessionModel.updateMany(
    { assignment: assignment._id, status: { $in: ACTIVE_TRAINING_SESSION_STATUSES } },
    {
      $set: {
        status: 'cancelled',
        cancelledBy: new Types.ObjectId(actor.userId),
        cancellationReason: 'Trainer assignment ended',
      },
      $unset: { busyMinutes: 1 },
      $currentDate: { updatedAt: true },
    },
  );

  await recordAuditEvent({
    action: 'training.assignment_ended',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainerAssignment',
    entityId: assignment._id.toString(),
    meta,
    metadata: {
      memberId: assignment.member.toString(),
      trainerId: assignment.trainer.toString(),
      reason: reason ?? null,
      cancelledSessions: cancelledSessions.modifiedCount,
    },
  });

  await notifyAssignmentParties(assignment, 'training.assignment_ended', '/training');

  return serializeWithRelations(assignment);
}

export async function getMyAssignment(actor: TrainingActor) {
  if (!isTrainerActor(actor) && !isAdminActor(actor)) {
    const member = await getMemberByUser(actor.userId);
    const assignment = await TrainerAssignmentModel.findOne({
      member: member._id,
      status: 'active',
    });
    return assignment ? serializeWithRelations(assignment) : null;
  }
  throw new HttpError(400, 'This endpoint is available to members only.', 'MEMBER_ONLY');
}

export async function listTrainerMembers(actor: TrainingActor) {
  if (!isTrainerActor(actor)) {
    throw new HttpError(403, 'This endpoint is available to trainers only.', 'TRAINER_ONLY');
  }
  const profile = await getTrainerByUser(actor.userId);
  const assignments = await TrainerAssignmentModel.find({
    trainer: profile._id,
    status: 'active',
  }).sort({ startedAt: -1 });
  const relations = await loadTrainingRelations(assignments);
  return assignments.map((assignment) =>
    serializeAssignment(assignment, relationsFor(assignment, relations)),
  );
}

export async function listAssignments(query: AssignmentListQuery, actor: TrainingActor) {
  const filter: QueryFilter<TrainerAssignment> = {};

  if (isAdminActor(actor)) {
    if (query.status) filter.status = query.status;
    if (query.trainerId) filter.trainer = query.trainerId;
    if (query.memberId) filter.member = query.memberId;
    if (query.branchId) filter.branch = query.branchId;
  } else if (isTrainerActor(actor)) {
    const profile = await getTrainerByUser(actor.userId);
    if (query.trainerId && query.trainerId !== profile._id.toString()) {
      throw new HttpError(403, 'Trainers may only view their own assignments.', 'FORBIDDEN');
    }
    filter.trainer = profile._id;
    if (query.status) filter.status = query.status;
    if (query.memberId) filter.member = query.memberId;
  } else {
    const member = await getMemberByUser(actor.userId);
    if (query.memberId && query.memberId !== member._id.toString()) {
      throw new HttpError(403, 'Members may only view their own assignments.', 'FORBIDDEN');
    }
    filter.member = member._id;
    if (query.status) filter.status = query.status;
  }

  const [assignments, total] = await Promise.all([
    TrainerAssignmentModel.find(filter)
      .sort({ startedAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    TrainerAssignmentModel.countDocuments(filter),
  ]);
  const relations = await loadTrainingRelations(assignments);

  return {
    items: assignments.map((assignment) =>
      serializeAssignment(assignment, relationsFor(assignment, relations)),
    ),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getMemberAssignmentHistory(memberId: string, actor: TrainingActor) {
  if (isTrainerActor(actor)) {
    const profile = await getTrainerByUser(actor.userId);
    const linkedAssignment = await TrainerAssignmentModel.exists({
      member: memberId,
      trainer: profile._id,
    });
    if (!linkedAssignment) {
      throw new HttpError(403, "You cannot view this member's assignment history.", 'FORBIDDEN');
    }
  } else {
    await assertMemberActorAccess(actor, memberId);
  }

  const assignments = await TrainerAssignmentModel.find({ member: memberId }).sort({
    startedAt: -1,
  });
  const relations = await loadTrainingRelations(assignments);
  return assignments.map((assignment) =>
    serializeAssignment(assignment, relationsFor(assignment, relations)),
  );
}

export async function assertActiveAssignment(
  memberId: string,
  trainerId: string,
): Promise<TrainerAssignmentDocument> {
  const assignment = await TrainerAssignmentModel.findOne({
    member: memberId,
    trainer: trainerId,
    status: 'active',
  });
  if (!assignment) {
    throw new HttpError(
      409,
      'The member is not currently assigned to this trainer.',
      'NO_ACTIVE_ASSIGNMENT',
    );
  }
  return assignment;
}

export async function assertAssignmentAccess(actor: TrainingActor, assignmentId: string) {
  const assignment = await getAssignment(assignmentId);
  if (isAdminActor(actor)) {
    return assignment;
  }
  if (isTrainerActor(actor)) {
    const profile = await assertTrainerActorAccess(actor, assignment.trainer.toString());
    if (profile._id.toString() !== assignment.trainer.toString()) {
      throw new HttpError(403, 'Trainers may only view their own assignments.', 'FORBIDDEN');
    }
    return assignment;
  }
  const member = await assertMemberActorAccess(actor, assignment.member.toString());
  if (member._id.toString() !== assignment.member.toString()) {
    throw new HttpError(403, 'Members may only view their own assignments.', 'FORBIDDEN');
  }
  return assignment;
}
