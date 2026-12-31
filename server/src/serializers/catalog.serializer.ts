import type { BranchDocument } from '../models/branch.model.js';
import type { MembershipPlanDocument } from '../models/membershipPlan.model.js';
import type { TrainerProfileDocument } from '../models/trainerProfile.model.js';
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

export interface BranchSummary {
  id: string;
  name: string;
  slug: string;
  city: string;
  isActive: boolean;
}

export function serializeBranchSummary(branch: BranchDocument): BranchSummary {
  return {
    id: branch._id.toString(),
    name: branch.name,
    slug: branch.slug,
    city: branch.city,
    isActive: branch.isActive,
  };
}

export function serializeBranch(branch: BranchDocument) {
  return {
    id: branch._id.toString(),
    name: branch.name,
    slug: branch.slug,
    addressLine1: branch.addressLine1,
    addressLine2: branch.addressLine2 ?? null,
    city: branch.city,
    state: branch.state,
    pincode: branch.pincode,
    country: branch.country,
    phone: branch.phone ?? null,
    email: branch.email ?? null,
    openingHours: branch.openingHours.map((entry) => ({
      day: entry.day,
      openTime: entry.openTime,
      closeTime: entry.closeTime,
    })),
    isActive: branch.isActive,
    createdAt: branch.createdAt.toISOString(),
    updatedAt: branch.updatedAt.toISOString(),
  };
}

export function serializeTrainer(
  profile: TrainerProfileDocument,
  user: UserDocument | undefined,
  branches: BranchDocument[],
) {
  return {
    id: profile._id.toString(),
    user: user
      ? {
          id: user._id.toString(),
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
        }
      : null,
    branches: branches.map((branch) => ({
      id: branch._id.toString(),
      name: branch.name,
      slug: branch.slug,
      city: branch.city,
      isActive: branch.isActive,
    })),
    bio: profile.bio ?? null,
    specializations: profile.specializations,
    experienceYears: profile.experienceYears ?? null,
    photoUrl: profile.photoUrl ?? null,
    isActive: profile.isActive,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

type PlanBranch = Pick<BranchDocument, '_id' | 'name' | 'slug' | 'city' | 'isActive'>;

export function serializePlanPublic(plan: MembershipPlanDocument, branches: PlanBranch[]) {
  return {
    id: plan._id.toString(),
    name: plan.name,
    slug: plan.slug,
    description: plan.description,
    durationDays: plan.durationDays,
    pricePaise: plan.pricePaise,
    currency: plan.currency,
    features: plan.features,
    allBranches: plan.branchIds.length === 0,
    branches: branches
      .filter((branch) => branch.isActive)
      .map((branch) => ({
        id: branch._id.toString(),
        name: branch.name,
        slug: branch.slug,
        city: branch.city,
      })),
    displayOrder: plan.displayOrder,
  };
}

export function serializePlanAdmin(plan: MembershipPlanDocument, branches: PlanBranch[]) {
  return {
    id: plan._id.toString(),
    name: plan.name,
    slug: plan.slug,
    description: plan.description,
    durationDays: plan.durationDays,
    pricePaise: plan.pricePaise,
    currency: plan.currency,
    branchIds: plan.branchIds.map((id) => id.toString()),
    branches: branches.map((branch) => ({
      id: branch._id.toString(),
      name: branch.name,
      slug: branch.slug,
      city: branch.city,
      isActive: branch.isActive,
    })),
    features: plan.features,
    displayOrder: plan.displayOrder,
    isActive: plan.isActive,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
  };
}
