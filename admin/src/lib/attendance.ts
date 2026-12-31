import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';
import type { BranchOption } from './catalog';

export type AttendanceStatus = 'present' | 'left' | 'invalid';
export type AttendanceMethod = 'qr' | 'manual' | 'auto';
export type AttendanceSource = 'self_scan' | 'trainer_scan' | 'admin';

export interface AttendanceMember {
  id: string;
  memberCode: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
}

export interface Attendance {
  id: string;
  member: AttendanceMember | null;
  branch: BranchOption | null;
  subscriptionId: string | null;
  date: string;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  method: AttendanceMethod;
  status: AttendanceStatus;
  source: AttendanceSource;
  recordedBy: string | null;
  deviceInfo: string | null;
  notes: string | null;
  corrections: Array<{
    at: string;
    by: string | null;
    field: string;
    from: string | null;
    to: string | null;
    reason: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface AttendancePagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AttendanceListResult {
  items: Attendance[];
  pagination: AttendancePagination;
}

export interface AttendanceListParams {
  page?: number;
  limit?: number;
  memberId?: string;
  branchId?: string;
  status?: AttendanceStatus;
  date?: string;
  from?: string;
  to?: string;
}

export interface AttendanceStats {
  from: string;
  to: string;
  totalVisits: number;
  uniqueMembers: number;
  currentlyCheckedIn: number;
  averageDurationMinutes: number;
  byBranch: Array<{ branchId: string; count: number }>;
  byDate: Array<{ date: string; count: number }>;
}

export interface BranchToday {
  date: string;
  summary: {
    total: number;
    currentlyIn: number;
    checkedOut: number;
  };
  items: Attendance[];
}

export interface ManualCheckInInput {
  memberId: string;
  branchId?: string;
  checkInAt?: string;
  notes?: string;
}

export interface AttendanceCorrectionInput {
  checkInAt?: string;
  checkOutAt?: string;
  notes?: string;
  reason?: string;
}

function queryString(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<
    [string, string | number | undefined]
  >) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listAttendance(params: AttendanceListParams = {}): Promise<AttendanceListResult> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<AttendanceListResult>(`/attendance${queryString(params)}`, { headers }),
  );
}

export function getAttendance(id: string): Promise<Attendance> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .get<{ attendance: Attendance }>(`/attendance/${id}`, { headers })
      .then((result) => result.attendance),
  );
}

export function getAttendanceStats(
  params: {
    date?: string;
    from?: string;
    to?: string;
    branchId?: string;
  } = {},
): Promise<AttendanceStats> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<AttendanceStats>(`/attendance/stats${queryString(params)}`, { headers }),
  );
}

export function getBranchToday(
  params: { date?: string; branchId?: string } = {},
): Promise<BranchToday> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<BranchToday>(`/attendance/branch/today${queryString(params)}`, { headers }),
  );
}

export function adminCheckOut(id: string, checkOutAt?: string): Promise<Attendance> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .patch<{ attendance: Attendance }>(
        `/attendance/${id}/checkout`,
        checkOutAt ? { checkOutAt } : {},
        { headers },
      )
      .then((result) => result.attendance),
  );
}

export function correctAttendance(
  id: string,
  input: AttendanceCorrectionInput,
): Promise<Attendance> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .patch<{ attendance: Attendance }>(`/attendance/${id}`, input, { headers })
      .then((result) => result.attendance),
  );
}

export function scanAttendance(token: string): Promise<Attendance> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .post<{ attendance: Attendance }>('/attendance/scan', { token }, { headers })
      .then((result) => result.attendance),
  );
}

export function manualCheckIn(input: ManualCheckInInput): Promise<Attendance> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .post<{ attendance: Attendance }>('/attendance/manual', input, { headers })
      .then((result) => result.attendance),
  );
}
