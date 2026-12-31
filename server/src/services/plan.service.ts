import type { QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  MembershipPlanModel,
  type BranchDocument,
  type MembershipPlan,
  type MembershipPlanDocument,
  type UserRole,
} from '../models/index.js';
import {
  paginationView,
  serializePlanAdmin,
  serializePlanPublic,
} from '../serializers/catalog.serializer.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import { buildSearchFilter } from '../utils/search.js';
import { normalizeSlug } from '../utils/slug.js';
import type {
  PlanAdminListQuery,
  PlanCreateInput,
  PlanListQuery,
  PlanUpdateInput,
} from '../validators/catalog.validator.js';
import { recordAuditEvent } from './audit.service.js';
import { assertActiveBranches } from './branchReference.service.js';

interface Actor {
  userId: string;
  role: UserRole;
}

function duplicateSlugError(): HttpError {
  return new HttpError(409, 'A membership plan with that slug already exists.', 'SLUG_IN_USE');
}

async function ensureUniqueSlug(slug: string, exceptId?: string): Promise<void> {
  const duplicate = await MembershipPlanModel.exists({
    slug,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  });

  if (duplicate) {
    throw duplicateSlugError();
  }
}

async function loadBranches(plans: MembershipPlanDocument[]): Promise<Map<string, BranchDocument>> {
  const ids = [...new Set(plans.flatMap((plan) => plan.branchIds.map((id) => id.toString())))];
  if (ids.length === 0) {
    return new Map();
  }

  const branches = await BranchModel.find({ _id: { $in: ids } });
  return new Map(branches.map((branch) => [branch._id.toString(), branch]));
}

function branchesForPlan(
  plan: MembershipPlanDocument,
  branches: Map<string, BranchDocument>,
): BranchDocument[] {
  return plan.branchIds
    .map((id) => branches.get(id.toString()))
    .filter((branch): branch is BranchDocument => branch !== undefined)
    .sort((left, right) => left.name.localeCompare(right.name));
}

async function getPlan(id: string): Promise<MembershipPlanDocument> {
  const plan = await MembershipPlanModel.findById(id);
  if (!plan) {
    throw new HttpError(404, 'Membership plan not found.', 'PLAN_NOT_FOUND');
  }
  return plan;
}

async function getAdminPlanView(id: string) {
  const plan = await getPlan(id);
  const branches = await loadBranches([plan]);
  return serializePlanAdmin(plan, branchesForPlan(plan, branches));
}

function auditPlan(
  action: 'plan.created' | 'plan.updated' | 'plan.status_changed',
  plan: MembershipPlanDocument,
  actor: Actor,
  meta: RequestMeta,
  extra: Record<string, string | number | boolean | null | undefined> = {},
): Promise<void> {
  return recordAuditEvent({
    action,
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'MembershipPlan',
    entityId: plan._id.toString(),
    meta,
    metadata: {
      name: plan.name,
      slug: plan.slug,
      pricePaise: plan.pricePaise,
      branchCount: plan.branchIds.length,
      ...extra,
    },
  });
}

function availabilityFilter(branchId: string | undefined): QueryFilter<MembershipPlan> | undefined {
  if (!branchId) {
    return undefined;
  }
  return {
    $or: [{ branchIds: { $size: 0 } }, { branchIds: branchId }],
  } as QueryFilter<MembershipPlan>;
}

export async function listPublicPlans(query: PlanListQuery) {
  const filter: QueryFilter<MembershipPlan> = { isActive: true };
  const availability = availabilityFilter(query.branchId);
  if (availability) {
    Object.assign(filter, availability);
  }
  const search = buildSearchFilter<MembershipPlan>(['name', 'description'], query.search);
  if (search) {
    Object.assign(filter, search);
  }

  const [plans, total] = await Promise.all([
    MembershipPlanModel.find(filter)
      .sort({ displayOrder: 1, pricePaise: 1, name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    MembershipPlanModel.countDocuments(filter),
  ]);
  const branches = await loadBranches(plans);

  return {
    items: plans.map((plan) => serializePlanPublic(plan, branchesForPlan(plan, branches))),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getPublicPlan(slug: string) {
  const plan = await MembershipPlanModel.findOne({
    slug: normalizeSlug(slug),
    isActive: true,
  });
  if (!plan) {
    throw new HttpError(404, 'Membership plan not found.', 'PLAN_NOT_FOUND');
  }
  const branches = await loadBranches([plan]);
  return serializePlanPublic(plan, branchesForPlan(plan, branches));
}

export async function listAdminPlans(query: PlanAdminListQuery) {
  const filter: QueryFilter<MembershipPlan> = {};
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }
  const availability = availabilityFilter(query.branchId);
  if (availability) {
    Object.assign(filter, availability);
  }
  const search = buildSearchFilter<MembershipPlan>(['name', 'description'], query.search);
  if (search) {
    Object.assign(filter, search);
  }

  const [plans, total] = await Promise.all([
    MembershipPlanModel.find(filter)
      .sort({ displayOrder: 1, pricePaise: 1, name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    MembershipPlanModel.countDocuments(filter),
  ]);
  const branches = await loadBranches(plans);

  return {
    items: plans.map((plan) => serializePlanAdmin(plan, branchesForPlan(plan, branches))),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getAdminPlan(id: string) {
  return getAdminPlanView(id);
}

export async function createPlan(input: PlanCreateInput, actor: Actor, meta: RequestMeta) {
  const slug = input.slug ?? normalizeSlug(input.name);
  if (slug.length < 2) {
    throw new HttpError(400, 'Provide an explicit slug for this plan name.', 'SLUG_REQUIRED');
  }

  const branchIds = input.branchIds ?? [];
  await Promise.all([ensureUniqueSlug(slug), assertActiveBranches(branchIds)]);

  try {
    const plan = await MembershipPlanModel.create({
      ...input,
      slug,
      branchIds,
      currency: 'INR',
      isActive: true,
    });
    await auditPlan('plan.created', plan, actor, meta);
    return getAdminPlanView(plan._id.toString());
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateSlugError();
    }
    throw error;
  }
}

export async function updatePlan(
  id: string,
  input: PlanUpdateInput,
  actor: Actor,
  meta: RequestMeta,
) {
  const plan = await getPlan(id);

  if (input.slug && input.slug !== plan.slug) {
    await ensureUniqueSlug(input.slug, id);
  }
  if (Array.isArray(input.branchIds)) {
    await assertActiveBranches(input.branchIds);
  }

  plan.set(input);
  try {
    await plan.save();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateSlugError();
    }
    throw error;
  }

  await auditPlan('plan.updated', plan, actor, meta, {
    fields: Object.keys(input).join(','),
  });
  return getAdminPlanView(id);
}

export async function setPlanStatus(
  id: string,
  isActive: boolean,
  actor: Actor,
  meta: RequestMeta,
) {
  const plan = await getPlan(id);
  plan.isActive = isActive;
  await plan.save();
  await auditPlan('plan.status_changed', plan, actor, meta, { isActive });
  return getAdminPlanView(id);
}
