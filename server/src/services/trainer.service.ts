import type { QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  MemberModel,
  TrainerProfileModel,
  UserModel,
  type BranchDocument,
  type TrainerProfile,
  type TrainerProfileDocument,
  type UserDocument,
  type UserRole,
} from '../models/index.js';
import type {
  TrainerAdminListQuery,
  TrainerCreateInput,
  TrainerUpdateInput,
} from '../validators/catalog.validator.js';
import { paginationView, serializeTrainer } from '../serializers/catalog.serializer.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import { buildSearchFilter } from '../utils/search.js';
import { recordAuditEvent } from './audit.service.js';
import { assertActiveBranches } from './branchReference.service.js';

interface Actor {
  userId: string;
  role: UserRole;
}

async function loadRelations(profiles: TrainerProfileDocument[]): Promise<{
  users: Map<string, UserDocument>;
  branches: Map<string, BranchDocument>;
}> {
  const userIds = profiles.map((profile) => profile.user.toString());
  const branchIds = profiles.flatMap((profile) => profile.branches.map((id) => id.toString()));

  const [users, branches] = await Promise.all([
    UserModel.find({ _id: { $in: [...new Set(userIds)] } }),
    BranchModel.find({ _id: { $in: [...new Set(branchIds)] } }),
  ]);

  return {
    users: new Map(users.map((user) => [user._id.toString(), user])),
    branches: new Map(branches.map((branch) => [branch._id.toString(), branch])),
  };
}

function orderedBranches(
  profile: TrainerProfileDocument,
  branches: Map<string, BranchDocument>,
): BranchDocument[] {
  return profile.branches
    .map((id) => branches.get(id.toString()))
    .filter((branch): branch is BranchDocument => branch !== undefined)
    .sort((left, right) => left.name.localeCompare(right.name));
}

function serializeWithRelations(
  profile: TrainerProfileDocument,
  relations: Awaited<ReturnType<typeof loadRelations>>,
) {
  return serializeTrainer(
    profile,
    relations.users.get(profile.user.toString()),
    orderedBranches(profile, relations.branches),
  );
}

async function getProfile(id: string): Promise<TrainerProfileDocument> {
  const profile = await TrainerProfileModel.findById(id);
  if (!profile) {
    throw new HttpError(404, 'Trainer profile not found.', 'TRAINER_NOT_FOUND');
  }
  return profile;
}

async function getEligibleUser(userId: string): Promise<UserDocument> {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new HttpError(400, 'The selected user does not exist.', 'USER_NOT_FOUND');
  }
  if (user.role === 'admin') {
    throw new HttpError(
      409,
      'Administrator accounts cannot be converted into trainer profiles.',
      'TRAINER_USER_INELIGIBLE',
    );
  }
  if (!user.isActive) {
    throw new HttpError(409, 'The selected user account is inactive.', 'TRAINER_USER_INACTIVE');
  }
  if (!user.isEmailVerified) {
    throw new HttpError(
      409,
      'The selected user must verify their email before becoming a trainer.',
      'TRAINER_USER_UNVERIFIED',
    );
  }
  return user;
}

async function getTrainerView(id: string) {
  const profile = await getProfile(id);
  const relations = await loadRelations([profile]);
  return serializeWithRelations(profile, relations);
}

function auditTrainer(
  action: 'trainer.created' | 'trainer.updated' | 'trainer.status_changed',
  profile: TrainerProfileDocument,
  actor: Actor,
  meta: RequestMeta,
  extra: Record<string, string | number | boolean | null | undefined> = {},
): Promise<void> {
  return recordAuditEvent({
    action,
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'TrainerProfile',
    entityId: profile._id.toString(),
    meta,
    metadata: {
      userId: profile.user.toString(),
      branchCount: profile.branches.length,
      ...extra,
    },
  });
}

export async function listAdminTrainers(query: TrainerAdminListQuery) {
  const filter: QueryFilter<TrainerProfile> = {};

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }
  if (query.branchId) {
    filter.branches = query.branchId;
  }
  if (query.search) {
    const matchingUsers = await UserModel.find(
      buildSearchFilter<UserDocument>(['fullName', 'email'], query.search),
    )
      .select('_id')
      .limit(1_000);
    const conditions: QueryFilter<TrainerProfile>[] = [];

    const profileSearch = buildSearchFilter<TrainerProfile>(
      ['bio', 'specializations'],
      query.search,
    );
    if (profileSearch) {
      conditions.push(profileSearch);
    }
    if (matchingUsers.length > 0) {
      conditions.push({ user: { $in: matchingUsers.map((user) => user._id) } });
    }
    if (conditions.length > 0) {
      filter.$or = conditions;
    } else {
      return { items: [], pagination: paginationView(query.page, query.limit, 0) };
    }
  }

  const [profiles, total] = await Promise.all([
    TrainerProfileModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    TrainerProfileModel.countDocuments(filter),
  ]);
  const relations = await loadRelations(profiles);

  return {
    items: profiles.map((profile) => serializeWithRelations(profile, relations)),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getAdminTrainer(id: string) {
  return getTrainerView(id);
}

export async function createTrainer(input: TrainerCreateInput, actor: Actor, meta: RequestMeta) {
  const user = await getEligibleUser(input.userId);

  if (await TrainerProfileModel.exists({ user: user._id })) {
    throw new HttpError(409, 'That user already has a trainer profile.', 'TRAINER_EXISTS');
  }
  if (user.role === 'member' && (await MemberModel.exists({ user: user._id }))) {
    throw new HttpError(
      409,
      'An account with a member profile cannot be converted into a trainer.',
      'TRAINER_MEMBER_PROFILE_EXISTS',
    );
  }

  const branchIds = input.branches ?? [];
  await assertActiveBranches(branchIds);
  const previousRole = user.role;

  let profile: TrainerProfileDocument;
  try {
    profile = await TrainerProfileModel.create({
      ...input,
      user: user._id,
      branches: branchIds,
      isActive: true,
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, 'That user already has a trainer profile.', 'TRAINER_EXISTS');
    }
    throw error;
  }

  if (previousRole === 'member') {
    user.role = 'trainer';
    try {
      await user.save();
    } catch (error) {
      await TrainerProfileModel.deleteOne({ _id: profile._id });
      throw error;
    }
  }

  await auditTrainer('trainer.created', profile, actor, meta, {
    promotedFromRole: previousRole,
  });
  return getTrainerView(profile._id.toString());
}

export async function updateTrainer(
  id: string,
  input: TrainerUpdateInput,
  actor: Actor,
  meta: RequestMeta,
) {
  const profile = await getProfile(id);

  if (Array.isArray(input.branches)) {
    await assertActiveBranches(input.branches);
  }

  const { experienceYears, ...changes } = input;
  profile.set(changes);
  if (experienceYears === null) {
    profile.set('experienceYears', undefined);
  } else if (experienceYears !== undefined) {
    profile.experienceYears = experienceYears;
  }
  await profile.save();
  await auditTrainer('trainer.updated', profile, actor, meta, {
    fields: Object.keys(input).join(','),
  });
  return getTrainerView(id);
}

export async function setTrainerStatus(
  id: string,
  isActive: boolean,
  actor: Actor,
  meta: RequestMeta,
) {
  const profile = await getProfile(id);

  if (isActive) {
    const user = await UserModel.findById(profile.user);
    if (!user || !user.isActive || !user.isEmailVerified) {
      throw new HttpError(
        409,
        'The linked user must be active and email-verified before this trainer can be enabled.',
        'TRAINER_USER_INELIGIBLE',
      );
    }
  }

  profile.isActive = isActive;
  await profile.save();
  await auditTrainer('trainer.status_changed', profile, actor, meta, { isActive });
  return getTrainerView(id);
}
