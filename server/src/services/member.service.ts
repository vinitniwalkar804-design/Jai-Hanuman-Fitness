import { randomInt } from 'node:crypto';
import type { QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  MemberModel,
  TrainerProfileModel,
  UserModel,
  type BranchDocument,
  type Member,
  type MemberDocument,
  type UserDocument,
  type UserRole,
} from '../models/index.js';
import { paginationView } from '../serializers/catalog.serializer.js';
import { serializeMember } from '../serializers/member.serializer.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import { buildSearchFilter } from '../utils/search.js';
import type {
  MemberAdminListQuery,
  MemberCreateInput,
  MemberStatus,
  MemberUpdateInput,
} from '../validators/member.validator.js';
import { recordAuditEvent } from './audit.service.js';
import { assertActiveBranches } from './branchReference.service.js';

interface Actor {
  userId: string;
  role: UserRole;
}

async function loadRelations(members: MemberDocument[]): Promise<{
  users: Map<string, UserDocument>;
  branches: Map<string, BranchDocument>;
}> {
  const userIds = members.map((member) => member.user.toString());
  const branchIds = members.map((member) => member.branch.toString());

  const [users, branches] = await Promise.all([
    UserModel.find({ _id: { $in: [...new Set(userIds)] } }),
    BranchModel.find({ _id: { $in: [...new Set(branchIds)] } }),
  ]);

  return {
    users: new Map(users.map((user) => [user._id.toString(), user])),
    branches: new Map(branches.map((branch) => [branch._id.toString(), branch])),
  };
}

function serializeWithRelations(
  member: MemberDocument,
  relations: Awaited<ReturnType<typeof loadRelations>>,
) {
  return serializeMember(
    member,
    relations.users.get(member.user.toString()),
    relations.branches.get(member.branch.toString()),
  );
}

async function getMember(id: string): Promise<MemberDocument> {
  const member = await MemberModel.findById(id);
  if (!member) {
    throw new HttpError(404, 'Member was not found.', 'MEMBER_NOT_FOUND');
  }
  return member;
}

async function getEligibleUser(userId: string): Promise<UserDocument> {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new HttpError(400, 'The selected user does not exist.', 'USER_NOT_FOUND');
  }
  if (user.role !== 'member') {
    throw new HttpError(
      409,
      'Only accounts with the member role can be linked to a member profile.',
      'MEMBER_USER_INELIGIBLE',
    );
  }
  if (!user.isActive) {
    throw new HttpError(409, 'The selected user account is inactive.', 'MEMBER_USER_INACTIVE');
  }
  if (!user.isEmailVerified) {
    throw new HttpError(
      409,
      'The selected user must verify their email before a member profile can be created.',
      'MEMBER_USER_UNVERIFIED',
    );
  }
  if (await MemberModel.exists({ user: user._id })) {
    throw new HttpError(409, 'That user already has a member profile.', 'MEMBER_EXISTS');
  }
  if (await TrainerProfileModel.exists({ user: user._id })) {
    throw new HttpError(
      409,
      'An account with a trainer profile cannot be converted into a member.',
      'MEMBER_USER_INELIGIBLE',
    );
  }
  return user;
}

function generateMemberCode(): string {
  return `JHF${randomInt(0, 1_000_000).toString().padStart(6, '0')}`;
}

async function createMemberDocument(
  data: Record<string, unknown> & { user: Member['user'] },
  providedCode: string | undefined,
): Promise<MemberDocument> {
  const maxAttempts = providedCode ? 1 : 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await MemberModel.create({
        ...data,
        memberCode: providedCode ?? generateMemberCode(),
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      if (await MemberModel.exists({ user: data.user })) {
        throw new HttpError(409, 'That user already has a member profile.', 'MEMBER_EXISTS');
      }
      if (providedCode || attempt === maxAttempts) {
        throw new HttpError(409, 'That member code is already in use.', 'MEMBER_CODE_IN_USE');
      }
    }
  }

  throw new HttpError(409, 'A unique member code could not be generated.', 'MEMBER_CODE_IN_USE');
}

async function getMemberView(id: string) {
  const member = await getMember(id);
  const relations = await loadRelations([member]);
  return serializeWithRelations(member, relations);
}

function auditMember(
  action: 'member.created' | 'member.updated' | 'member.status_changed',
  member: MemberDocument,
  actor: Actor,
  meta: RequestMeta,
  extra: Record<string, string | number | boolean | null | undefined> = {},
): Promise<void> {
  return recordAuditEvent({
    action,
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Member',
    entityId: member._id.toString(),
    meta,
    metadata: {
      userId: member.user.toString(),
      branchId: member.branch.toString(),
      status: member.status,
      ...extra,
    },
  });
}

export async function listAdminMembers(query: MemberAdminListQuery) {
  const filter: QueryFilter<Member> = {};

  if (query.status) {
    filter.status = query.status;
  }
  if (query.branchId) {
    filter.branch = query.branchId;
  }
  if (query.search) {
    const matchingUsers = await UserModel.find(
      buildSearchFilter<UserDocument>(['fullName', 'email', 'phone'], query.search),
    )
      .select('_id')
      .limit(1_000);
    const conditions: QueryFilter<Member>[] = [];

    const memberCodeSearch = buildSearchFilter<Member>(['memberCode'], query.search);
    if (memberCodeSearch) {
      conditions.push(memberCodeSearch);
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

  const [members, total] = await Promise.all([
    MemberModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    MemberModel.countDocuments(filter),
  ]);
  const relations = await loadRelations(members);

  return {
    items: members.map((member) => serializeWithRelations(member, relations)),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getAdminMember(id: string) {
  return getMemberView(id);
}

export async function createMember(input: MemberCreateInput, actor: Actor, meta: RequestMeta) {
  const user = await getEligibleUser(input.userId);
  await assertActiveBranches([input.branchId]);

  if (input.memberCode && (await MemberModel.exists({ memberCode: input.memberCode }))) {
    throw new HttpError(409, 'That member code is already in use.', 'MEMBER_CODE_IN_USE');
  }

  const { userId: _userId, branchId, status, memberCode, ...profile } = input;
  const member = await createMemberDocument(
    {
      ...profile,
      user: user._id,
      branch: branchId,
      status: status ?? 'active',
    },
    memberCode,
  );

  await auditMember('member.created', member, actor, meta);
  return getMemberView(member._id.toString());
}

const NULLABLE_MEMBER_FIELDS = [
  'dateOfBirth',
  'gender',
  'heightCm',
  'weightKg',
  'goal',
  'bloodGroup',
  'emergencyContact',
  'medicalNotes',
] as const;

export async function updateMember(
  id: string,
  input: MemberUpdateInput,
  actor: Actor,
  meta: RequestMeta,
) {
  const member = await getMember(id);

  if (input.branchId && input.branchId !== member.branch.toString()) {
    await assertActiveBranches([input.branchId]);
  }
  if (
    input.memberCode &&
    input.memberCode !== member.memberCode &&
    (await MemberModel.exists({ memberCode: input.memberCode, _id: { $ne: member._id } }))
  ) {
    throw new HttpError(409, 'That member code is already in use.', 'MEMBER_CODE_IN_USE');
  }

  const { branchId, memberCode, ...rawChanges } = input;
  const changes: Record<string, unknown> = { ...rawChanges };

  for (const field of NULLABLE_MEMBER_FIELDS) {
    if (changes[field] === null) {
      member.set(field, undefined);
      delete changes[field];
    }
  }

  if (branchId) {
    member.set('branch', branchId);
  }
  if (memberCode) {
    member.memberCode = memberCode;
  }
  member.set(changes);

  try {
    await member.save();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, 'That member code is already in use.', 'MEMBER_CODE_IN_USE');
    }
    throw error;
  }

  await auditMember('member.updated', member, actor, meta, {
    fields: Object.keys(input).join(','),
  });
  return getMemberView(id);
}

export async function setMemberStatus(
  id: string,
  status: MemberStatus,
  actor: Actor,
  meta: RequestMeta,
) {
  const member = await getMember(id);
  const previousStatus = member.status;

  if (status === 'active') {
    const user = await UserModel.findById(member.user);
    if (!user || user.role !== 'member') {
      throw new HttpError(
        409,
        'The linked account must have the member role before this member can be activated.',
        'MEMBER_USER_INELIGIBLE',
      );
    }
    if (!user.isActive) {
      throw new HttpError(409, 'The linked user account is inactive.', 'MEMBER_USER_INACTIVE');
    }
    if (!user.isEmailVerified) {
      throw new HttpError(
        409,
        'The linked user must verify their email before this member can be activated.',
        'MEMBER_USER_UNVERIFIED',
      );
    }
  }

  member.status = status;
  await member.save();
  await auditMember('member.status_changed', member, actor, meta, {
    previousStatus,
  });
  return getMemberView(id);
}
