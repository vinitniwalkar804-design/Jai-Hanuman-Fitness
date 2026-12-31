import { apiClient } from './apiClient';
import { authApi, type AuthHeaders } from './auth';

export type AttendanceStatus = 'present' | 'left' | 'invalid';

export type AttendanceMember = {
  id: string;
  memberCode: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
};

export type AttendanceBranch = {
  id: string;
  name: string;
  city?: string;
  address?: string;
};

export type Attendance = {
  id: string;
  member: AttendanceMember | null;
  branch: AttendanceBranch | null;
  subscriptionId: string | null;
  date: string;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  method: 'qr' | 'manual' | 'auto';
  status: AttendanceStatus;
  source: 'self_scan' | 'trainer_scan' | 'admin';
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
};

export type AttendanceQr = {
  token: string;
  expiresAt: string;
  ttlSeconds: number;
};

export type CurrentAttendance = {
  dateKey: string;
  checkedIn: boolean;
  attendance: Attendance | null;
};

export type AttendanceStats = {
  totalVisits: number;
  thisMonthVisits: number;
  thisYearVisits: number;
  currentStreak: number;
  lastVisitAt: string | null;
};

export type AttendancePagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type AttendanceListResult = {
  items: Attendance[];
  pagination: AttendancePagination;
};

export type AttendanceHistoryParams = {
  page?: number;
  limit?: number;
  status?: AttendanceStatus;
  date?: string;
  from?: string;
  to?: string;
};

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

function authed<T>(operation: (headers: AuthHeaders) => Promise<T>): Promise<T> {
  return authApi.withAuth(operation);
}

export function getAttendanceQr(): Promise<AttendanceQr> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ qr: AttendanceQr }>('/attendance/qr', { headers });
    return result.qr;
  });
}

export function regenerateAttendanceQr(): Promise<AttendanceQr> {
  return authed(async (headers) => {
    const result = await apiClient.post<{ qr: AttendanceQr }>(
      '/attendance/qr/regenerate',
      undefined,
      { headers },
    );
    return result.qr;
  });
}

export function revokeAttendanceQr(): Promise<{ revoked: number }> {
  return authed((headers) =>
    apiClient.post<{ revoked: number }>('/attendance/qr/revoke', undefined, { headers }),
  );
}

export function getCurrentAttendance(): Promise<CurrentAttendance> {
  return authed((headers) =>
    apiClient.get<CurrentAttendance>('/attendance/me/current', { headers }),
  );
}

export function getMyAttendanceStats(): Promise<AttendanceStats> {
  return authed((headers) => apiClient.get<AttendanceStats>('/attendance/me/stats', { headers }));
}

export function getMyAttendance(
  params: AttendanceHistoryParams = {},
): Promise<AttendanceListResult> {
  return authed((headers) =>
    apiClient.get<AttendanceListResult>(`/attendance/me${queryString(params)}`, { headers }),
  );
}

export function checkInAttendance(token: string): Promise<Attendance> {
  return authed(async (headers) => {
    const result = await apiClient.post<{ attendance: Attendance }>(
      '/attendance/check-in',
      { token },
      { headers },
    );
    return result.attendance;
  });
}

export function checkOutAttendance(attendanceId?: string): Promise<Attendance> {
  return authed(async (headers) => {
    const result = await apiClient.post<{ attendance: Attendance }>(
      '/attendance/check-out',
      {
        ...(attendanceId ? { attendanceId } : {}),
      },
      { headers },
    );
    return result.attendance;
  });
}
