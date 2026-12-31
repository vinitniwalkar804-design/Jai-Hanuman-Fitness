import type { QueryFilter } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import { BranchModel, type Branch, type BranchDocument, type UserRole } from '../models/index.js';
import type {
  BranchAdminListQuery,
  BranchCreateInput,
  BranchListQuery,
  BranchUpdateInput,
} from '../validators/catalog.validator.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import { buildSearchFilter } from '../utils/search.js';
import { normalizeSlug } from '../utils/slug.js';
import { paginationView } from '../serializers/catalog.serializer.js';
import { recordAuditEvent } from './audit.service.js';

interface Actor {
  userId: string;
  role: UserRole;
}

function duplicateSlugError(): HttpError {
  return new HttpError(409, 'A branch with that slug already exists.', 'SLUG_IN_USE');
}

async function ensureUniqueSlug(slug: string, exceptId?: string): Promise<void> {
  const duplicate = await BranchModel.exists({
    slug,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  });

  if (duplicate) {
    throw duplicateSlugError();
  }
}

function auditBranch(
  action: 'branch.created' | 'branch.updated' | 'branch.status_changed',
  branch: BranchDocument,
  actor: Actor,
  meta: RequestMeta,
  extra: Record<string, string | number | boolean | null | undefined> = {},
): Promise<void> {
  return recordAuditEvent({
    action,
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Branch',
    entityId: branch._id.toString(),
    meta,
    metadata: { name: branch.name, slug: branch.slug, ...extra },
  });
}

export async function listPublicBranches(query: BranchListQuery) {
  const filter: QueryFilter<Branch> = { isActive: true };
  const search = buildSearchFilter<Branch>(['name', 'city', 'state', 'addressLine1'], query.search);
  if (search) {
    Object.assign(filter, search);
  }

  const [branches, total] = await Promise.all([
    BranchModel.find(filter)
      .sort({ name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    BranchModel.countDocuments(filter),
  ]);

  return { branches, pagination: paginationView(query.page, query.limit, total) };
}

export async function getPublicBranch(slug: string): Promise<BranchDocument> {
  const branch = await BranchModel.findOne({ slug: normalizeSlug(slug), isActive: true });
  if (!branch) {
    throw new HttpError(404, 'Branch not found.', 'BRANCH_NOT_FOUND');
  }
  return branch;
}

export async function listAdminBranches(query: BranchAdminListQuery) {
  const filter: QueryFilter<Branch> = {};
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }
  const search = buildSearchFilter<Branch>(['name', 'city', 'state', 'addressLine1'], query.search);
  if (search) {
    Object.assign(filter, search);
  }

  const [branches, total] = await Promise.all([
    BranchModel.find(filter)
      .sort({ name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    BranchModel.countDocuments(filter),
  ]);

  return { branches, pagination: paginationView(query.page, query.limit, total) };
}

export async function getAdminBranch(id: string): Promise<BranchDocument> {
  const branch = await BranchModel.findById(id);
  if (!branch) {
    throw new HttpError(404, 'Branch not found.', 'BRANCH_NOT_FOUND');
  }
  return branch;
}

export async function createBranch(
  input: BranchCreateInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<BranchDocument> {
  const slug = input.slug ?? normalizeSlug(input.name);
  if (slug.length < 2) {
    throw new HttpError(400, 'Provide an explicit slug for this branch name.', 'SLUG_REQUIRED');
  }

  await ensureUniqueSlug(slug);

  try {
    const branch = await BranchModel.create({ ...input, slug, isActive: true });
    await auditBranch('branch.created', branch, actor, meta);
    return branch;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateSlugError();
    }
    throw error;
  }
}

export async function updateBranch(
  id: string,
  input: BranchUpdateInput,
  actor: Actor,
  meta: RequestMeta,
): Promise<BranchDocument> {
  const branch = await getAdminBranch(id);

  if (input.slug && input.slug !== branch.slug) {
    await ensureUniqueSlug(input.slug, id);
  }

  branch.set(input);
  try {
    await branch.save();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateSlugError();
    }
    throw error;
  }

  await auditBranch('branch.updated', branch, actor, meta, {
    fields: Object.keys(input).join(','),
  });
  return branch;
}

export async function setBranchStatus(
  id: string,
  isActive: boolean,
  actor: Actor,
  meta: RequestMeta,
): Promise<BranchDocument> {
  const branch = await getAdminBranch(id);
  branch.isActive = isActive;
  await branch.save();
  await auditBranch('branch.status_changed', branch, actor, meta, { isActive });
  return branch;
}
