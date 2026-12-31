import { apiClient } from './apiClient';
import { authApi, type AuthHeaders } from './auth';

export type TrainingSessionStatus =
  'requested' | 'confirmed' | 'completed' | 'cancelled' | 'missed';
export type TrainingSessionSource = 'member_request' | 'staff_created';

export interface TrainingBranch {
  id: string;
  name: string;
  slug?: string;
  city?: string;
  isActive?: boolean;
}

export interface TrainingPerson {
  id: string;
  fullName: string | null;
  email?: string | null;
  photoUrl?: string | null;
  memberCode?: string;
}

export interface TrainerCard {
  id: string;
  user: { id: string; fullName: string | null } | null;
  bio: string | null;
  specializations: string[];
  experienceYears: number | null;
  photoUrl: string | null;
  branches: TrainingBranch[];
  isActive: boolean;
}

export interface AvailableSlot {
  startTime: string;
  endTime: string;
  startMinute: number;
  endMinute: number;
}

export interface TrainerAssignment {
  id: string;
  member: TrainingPerson;
  trainer: TrainerCard | { id: string; user?: { id: string; fullName: string | null } | null };
  branch: TrainingBranch | null;
  status: 'active' | 'ended';
  assignedBy: string;
  startedAt: string;
  endedAt: string | null;
  endReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingSession {
  id: string;
  member: TrainingPerson;
  trainer: TrainingPerson;
  branch: TrainingBranch | null;
  assignmentId: string;
  dateKey: string;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  status: TrainingSessionStatus;
  source: TrainingSessionSource;
  notes: string | null;
  createdBy: string;
  cancelledBy: string | null;
  cancellationReason: string | null;
  rescheduleHistory: Array<{
    fromDateKey: string;
    fromStartMinute: number;
    fromEndMinute: number;
    toDateKey: string;
    toStartMinute: number;
    toEndMinute: number;
    reason: string | null;
    changedBy: string;
    changedAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface TrainerListResult {
  items: TrainerCard[];
  pagination: TrainingPagination;
}

export interface SessionListResult {
  items: TrainingSession[];
  pagination: TrainingPagination;
}

export interface AssignmentListResult {
  items: TrainerAssignment[];
  pagination: TrainingPagination;
}

export interface TrainerScheduleResult {
  items: TrainingSession[];
  total: number;
}

export interface CreateTrainingSessionInput {
  memberId?: string;
  trainerId: string;
  branchId: string;
  dateKey: string;
  startMinute: number;
  durationMinutes?: number;
  notes?: string;
}

export interface RescheduleTrainingSessionInput {
  dateKey: string;
  startMinute: number;
  reason?: string;
}

export interface TrainingSessionStatusInput {
  status: 'confirmed' | 'completed' | 'cancelled' | 'missed';
  reason?: string;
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

function authed<T>(operation: (headers: AuthHeaders) => Promise<T>): Promise<T> {
  return authApi.withAuth(operation);
}

export function listPublicTrainers(
  params: {
    page?: number;
    limit?: number;
    branchId?: string;
    search?: string;
  } = {},
): Promise<TrainerListResult> {
  return authed((headers) =>
    apiClient.get<TrainerListResult>(`/training/trainers${queryString(params)}`, { headers }),
  );
}

export function getPublicTrainer(trainerId: string): Promise<TrainerCard> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ trainer: TrainerCard }>(
      `/training/trainers/${trainerId}`,
      {
        headers,
      },
    );
    return result.trainer;
  });
}

export function getAvailableSlots(
  trainerId: string,
  dateKey: string,
  durationMinutes = 60,
): Promise<AvailableSlot[]> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ slots: AvailableSlot[] }>(
      `/training/availability/${trainerId}/slots${queryString({ dateKey, durationMinutes })}`,
      { headers },
    );
    return result.slots;
  });
}

export function getMyTrainerAssignment(): Promise<TrainerAssignment | null> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ assignment: TrainerAssignment | null }>(
      '/training/assignments/me',
      { headers },
    );
    return result.assignment;
  });
}

export function listTrainerAssignments(): Promise<TrainerAssignment[]> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ assignments: TrainerAssignment[] }>(
      '/training/assignments/trainer',
      { headers },
    );
    return result.assignments;
  });
}

export function listAssignmentHistory(memberId: string): Promise<TrainerAssignment[]> {
  return authed(async (headers) => {
    const result = await apiClient.get<{ assignments: TrainerAssignment[] }>(
      `/training/assignments/history/${memberId}`,
      { headers },
    );
    return result.assignments;
  });
}

export function getTrainerSchedule(
  params: { dateKey?: string } = {},
): Promise<TrainerScheduleResult> {
  return authed((headers) =>
    apiClient.get<TrainerScheduleResult>(`/training/schedule${queryString(params)}`, { headers }),
  );
}

export function listTrainingSessions(
  params: {
    page?: number;
    limit?: number;
    dateKey?: string;
    status?: TrainingSessionStatus;
    memberId?: string;
    trainerId?: string;
  } = {},
): Promise<SessionListResult> {
  return authed((headers) =>
    apiClient.get<SessionListResult>(`/training/sessions${queryString(params)}`, { headers }),
  );
}

export function createTrainingSession(input: CreateTrainingSessionInput): Promise<TrainingSession> {
  return authed(async (headers) => {
    const result = await apiClient.post<{ session: TrainingSession }>('/training/sessions', input, {
      headers,
    });
    return result.session;
  });
}

export function cancelTrainingSession(
  sessionId: string,
  reason?: string,
): Promise<TrainingSession> {
  return updateTrainingSessionStatus(sessionId, { status: 'cancelled', reason });
}

export function updateTrainingSessionStatus(
  sessionId: string,
  input: TrainingSessionStatusInput,
): Promise<TrainingSession> {
  return authed(async (headers) => {
    const result = await apiClient.patch<{ session: TrainingSession }>(
      `/training/sessions/${sessionId}/status`,
      input,
      { headers },
    );
    return result.session;
  });
}

export function rescheduleTrainingSession(
  sessionId: string,
  input: RescheduleTrainingSessionInput,
): Promise<TrainingSession> {
  return authed(async (headers) => {
    const result = await apiClient.post<{ session: TrainingSession }>(
      `/training/sessions/${sessionId}/reschedule`,
      input,
      { headers },
    );
    return result.session;
  });
}

export function parseRescheduleInput(
  dateKey: string,
  time: string,
): { dateKey: string; startMinute: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }

  const [year, month, day] = dateKey.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    return null;
  }

  const [hours, minutes] = time.split(':').map(Number);
  return { dateKey, startMinute: hours * 60 + minutes };
}
