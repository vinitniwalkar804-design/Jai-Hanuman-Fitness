import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';
import type { BranchOption, Pagination } from './catalog';

export const MEMBER_STATUSES = [
  'pending_verification',
  'active',
  'inactive',
  'suspended',
  'cancelled',
] as const;

export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  pending_verification: 'Pending verification',
  active: 'Active',
  inactive: 'Inactive',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
};

export const MEMBER_GOALS = ['lose_weight', 'gain_muscle', 'endurance', 'general'] as const;
export const MEMBER_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;

export type MemberGoal = (typeof MEMBER_GOALS)[number];
export type MemberGender = (typeof MEMBER_GENDERS)[number];

export interface MemberUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  isEmailVerified: boolean;
  lastLoginAt: string | null;
}

export interface EmergencyContact {
  name: string | null;
  relationship: string | null;
  phone: string | null;
}

export interface Member {
  id: string;
  memberCode: string;
  user: MemberUser | null;
  branch: BranchOption | null;
  status: MemberStatus;
  joiningDate: string | null;
  dateOfBirth: string | null;
  gender: MemberGender | null;
  heightCm: number | null;
  weightKg: number | null;
  goal: MemberGoal | null;
  bloodGroup: string | null;
  emergencyContact: EmergencyContact | null;
  medicalNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemberListResult {
  items: Member[];
  pagination: Pagination;
}

export interface MemberListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: MemberStatus;
  branchId?: string;
}

export interface MemberInput {
  userId: string;
  branchId: string;
  memberCode?: string;
  status?: MemberStatus;
  joiningDate?: string;
  dateOfBirth?: string;
  gender?: MemberGender;
  heightCm?: number;
  weightKg?: number;
  goal?: MemberGoal;
  bloodGroup?: string;
  emergencyContact?: {
    name?: string;
    relationship?: string;
    phone?: string;
  };
  medicalNotes?: string;
}

export interface MemberUpdateInput {
  memberCode?: string;
  branchId?: string;
  joiningDate?: string;
  dateOfBirth?: string | null;
  gender?: MemberGender | null;
  heightCm?: number | null;
  weightKg?: number | null;
  goal?: MemberGoal | null;
  bloodGroup?: string | null;
  emergencyContact?: {
    name?: string;
    relationship?: string;
    phone?: string;
  } | null;
  medicalNotes?: string | null;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }

  const value = search.toString();
  return value ? `?${value}` : '';
}

function listQuery(params: MemberListParams): string {
  return queryString({
    page: params.page,
    limit: params.limit,
    search: params.search,
    status: params.status,
    branchId: params.branchId,
  });
}

export const membersApi = {
  listMembers(params: MemberListParams = {}) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.get<MemberListResult>(`/members${listQuery(params)}`, { headers }),
    );
  },
  getMember(id: string) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.get<{ member: Member }>(`/members/${id}`, { headers }),
    );
  },
  createMember(input: MemberInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.post<{ member: Member }>('/members', input, { headers }),
    );
  },
  updateMember(id: string, input: MemberUpdateInput) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ member: Member }>(`/members/${id}`, input, { headers }),
    );
  },
  setMemberStatus(id: string, status: MemberStatus) {
    return adminAuthApi.withAuth((headers) =>
      apiClient.patch<{ member: Member }>(`/members/${id}/status`, { status }, { headers }),
    );
  },
};
