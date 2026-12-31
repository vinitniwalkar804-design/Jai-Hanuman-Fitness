import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Branch {
  id: string;
  name: string;
  slug: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string;
  country: string;
  phone: string | null;
  email: string | null;
  openingHours: Array<{ day: string; openTime: string; closeTime: string }>;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BranchOption {
  id: string;
  name: string;
  slug: string;
  city: string;
  isActive: boolean;
}

export interface Trainer {
  id: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    isActive: boolean;
    isEmailVerified: boolean;
  } | null;
  branches: BranchOption[];
  bio: string | null;
  specializations: string[];
  experienceYears: number | null;
  photoUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPlan {
  id: string;
  name: string;
  slug: string;
  description: string;
  durationDays: number;
  pricePaise: number;
  currency: 'INR';
  branchIds: string[];
  branches: BranchOption[];
  features: string[];
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ListResult<T> {
  items: T[];
  pagination: Pagination;
}

export interface ListParams {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
  branchId?: string;
}

export interface BranchInput {
  name: string;
  slug?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  country?: string;
  phone?: string;
  email?: string;
}

export type BranchUpdateInput = Omit<Partial<BranchInput>, 'addressLine2' | 'phone' | 'email'> & {
  addressLine2?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type TrainerUpdateInput = Omit<TrainerInput, 'userId' | 'experienceYears' | 'photoUrl'> & {
  experienceYears?: number | null;
  photoUrl?: string | null;
};

export interface TrainerInput {
  userId?: string;
  branches?: string[];
  bio?: string;
  specializations?: string[];
  experienceYears?: number;
  photoUrl?: string;
}

export interface PlanInput {
  name: string;
  slug?: string;
  description: string;
  durationDays: number;
  pricePaise: number;
  branchIds?: string[];
  features?: string[];
  displayOrder?: number;
}

function queryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }

  const value = search.toString();
  return value ? `?${value}` : '';
}

function listQuery(params: ListParams): string {
  return queryString({
    page: params.page,
    limit: params.limit,
    search: params.search,
    isActive: params.isActive,
    branchId: params.branchId,
  });
}

export const catalogApi = {
  listBranches(params: ListParams = {}) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.get<ListResult<Branch>>(`/branches/admin/all${listQuery(params)}`, { headers }),
    );
  },
  createBranch(input: BranchInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.post<{ branch: Branch }>('/branches', input, { headers }),
    );
  },
  updateBranch(id: string, input: BranchUpdateInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ branch: Branch }>(`/branches/${id}`, input, { headers }),
    );
  },
  setBranchStatus(id: string, isActive: boolean) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ branch: Branch }>(`/branches/${id}/status`, { isActive }, { headers }),
    );
  },
  listTrainers(params: ListParams = {}) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.get<ListResult<Trainer>>(`/trainers/admin/all${listQuery(params)}`, { headers }),
    );
  },
  createTrainer(input: TrainerInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.post<{ trainer: Trainer }>('/trainers', input, { headers }),
    );
  },
  updateTrainer(id: string, input: TrainerUpdateInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ trainer: Trainer }>(`/trainers/${id}`, input, { headers }),
    );
  },
  setTrainerStatus(id: string, isActive: boolean) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ trainer: Trainer }>(`/trainers/${id}/status`, { isActive }, { headers }),
    );
  },
  listPlans(params: ListParams = {}) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.get<ListResult<MembershipPlan>>(`/plans/admin/all${listQuery(params)}`, {
        headers,
      }),
    );
  },
  createPlan(input: PlanInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.post<{ plan: MembershipPlan }>('/plans', input, { headers }),
    );
  },
  updatePlan(id: string, input: Partial<PlanInput>) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ plan: MembershipPlan }>(`/plans/${id}`, input, { headers }),
    );
  },
  setPlanStatus(id: string, isActive: boolean) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ plan: MembershipPlan }>(`/plans/${id}/status`, { isActive }, { headers }),
    );
  },
};
