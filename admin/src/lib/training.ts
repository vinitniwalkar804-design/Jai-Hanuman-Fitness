import { adminAuthApi } from './auth';
import { apiClient } from './apiClient';
import type { BranchOption } from './catalog';

export type TrainingSessionStatus =
  'requested' | 'confirmed' | 'completed' | 'cancelled' | 'missed';
export type WeekDay =
  'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListResult<T> {
  items: T[];
  pagination: Pagination;
}

export interface TrainerCard {
  id: string;
  user: { id: string; fullName: string } | null;
  bio: string | null;
  specializations: string[];
  experienceYears: number | null;
  photoUrl: string | null;
  branches: BranchOption[];
  isActive: boolean;
}

export interface TimeSlot {
  startTime: string;
  endTime: string;
  breakStart: string | null;
  breakEnd: string | null;
}

export interface WeeklyAvailabilitySlot extends TimeSlot {
  day: WeekDay;
}

export interface AvailabilityException {
  dateKey: string;
  type: 'unavailable' | 'custom';
  reason: string | null;
  slots: TimeSlot[];
}

export interface Availability {
  id: string;
  trainerId: string;
  timezone: string;
  slotMinutes: number;
  bufferMinutes: number;
  weeklySlots: WeeklyAvailabilitySlot[];
  exceptions: AvailabilityException[];
  updatedAt: string;
}

export interface AvailabilityInput {
  slotMinutes: number;
  bufferMinutes: number;
  weeklySlots: WeeklyAvailabilitySlot[];
  exceptions: AvailabilityException[];
}

export interface AvailableSlot {
  startTime: string;
  endTime: string;
  startMinute: number;
  endMinute: number;
}

export interface TrainerAssignment {
  id: string;
  member: {
    id: string;
    fullName: string | null;
    email: string | null;
    memberCode?: string;
    status?: string;
  };
  trainer: TrainerCard;
  branch: BranchOption | null;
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
  member: { id: string; fullName: string | null; email: string | null };
  trainer: { id: string; fullName: string | null; photoUrl: string | null };
  branch: BranchOption | null;
  assignmentId: string;
  dateKey: string;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  status: TrainingSessionStatus;
  source: 'member_request' | 'staff_created';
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

export interface ScheduleResult {
  items: TrainingSession[];
  total: number;
}

export type AssignmentInput = {
  memberId: string;
  trainerId: string;
  branchId: string;
  notes?: string;
};

export type SessionCreateInput = {
  memberId: string;
  trainerId: string;
  branchId: string;
  dateKey: string;
  startMinute: number;
  durationMinutes: number;
  notes?: string;
};

export type SessionStatusInput = {
  status: Extract<TrainingSessionStatus, 'confirmed' | 'completed' | 'cancelled' | 'missed'>;
  reason?: string;
};

export type SessionRescheduleInput = {
  dateKey: string;
  startMinute: number;
  reason?: string;
};

function queryString(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<
    [string, string | number | boolean | undefined]
  >) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function listTrainingTrainers(
  params: { page?: number; limit?: number; branchId?: string; search?: string } = {},
): Promise<ListResult<TrainerCard>> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<ListResult<TrainerCard>>(`/training/trainers${queryString(params)}`, { headers }),
  );
}

export function getTrainerAvailability(trainerId: string): Promise<Availability | null> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .get<{ availability: Availability | null }>(`/training/availability/${trainerId}`, {
        headers,
      })
      .then((result) => result.availability),
  );
}

export function saveTrainerAvailability(
  trainerId: string,
  input: AvailabilityInput,
): Promise<Availability> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .put<{ availability: Availability }>(`/training/availability/${trainerId}`, input, {
        headers,
      })
      .then((result) => result.availability),
  );
}

export function getAvailableSlots(
  trainerId: string,
  params: { dateKey: string; durationMinutes?: number },
): Promise<AvailableSlot[]> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .get<{ slots: AvailableSlot[] }>(
        `/training/availability/${trainerId}/slots${queryString(params)}`,
        { headers },
      )
      .then((result) => result.slots),
  );
}

export function getTrainingSchedule(
  params: {
    dateKey?: string;
    fromDateKey?: string;
    toDateKey?: string;
    trainerId?: string;
    branchId?: string;
  } = {},
): Promise<ScheduleResult> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<ScheduleResult>(`/training/schedule${queryString(params)}`, { headers }),
  );
}

export function listTrainerAssignments(
  params: {
    page?: number;
    limit?: number;
    status?: 'active' | 'ended';
    trainerId?: string;
    memberId?: string;
    branchId?: string;
  } = {},
): Promise<ListResult<TrainerAssignment>> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<ListResult<TrainerAssignment>>(`/training/assignments${queryString(params)}`, {
      headers,
    }),
  );
}

export function createTrainerAssignment(input: AssignmentInput): Promise<TrainerAssignment> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .post<{ assignment: TrainerAssignment }>('/training/assignments', input, { headers })
      .then((result) => result.assignment),
  );
}

export function endTrainerAssignment(id: string, reason?: string): Promise<TrainerAssignment> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .patch<{ assignment: TrainerAssignment }>(
        `/training/assignments/${id}/end`,
        reason ? { reason } : {},
        { headers },
      )
      .then((result) => result.assignment),
  );
}

export function listTrainingSessions(
  params: {
    page?: number;
    limit?: number;
    status?: TrainingSessionStatus;
    trainerId?: string;
    memberId?: string;
    branchId?: string;
    dateKey?: string;
    fromDateKey?: string;
    toDateKey?: string;
  } = {},
): Promise<ListResult<TrainingSession>> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<ListResult<TrainingSession>>(`/training/sessions${queryString(params)}`, {
      headers,
    }),
  );
}

export function createTrainingSession(input: SessionCreateInput): Promise<TrainingSession> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .post<{ session: TrainingSession }>('/training/sessions', input, { headers })
      .then((result) => result.session),
  );
}

export function updateTrainingSessionStatus(
  id: string,
  input: SessionStatusInput,
): Promise<TrainingSession> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .patch<{ session: TrainingSession }>(`/training/sessions/${id}/status`, input, { headers })
      .then((result) => result.session),
  );
}

export function rescheduleTrainingSession(
  id: string,
  input: SessionRescheduleInput,
): Promise<TrainingSession> {
  return adminAuthApi.withAuth((headers) =>
    apiClient
      .post<{ session: TrainingSession }>(`/training/sessions/${id}/reschedule`, input, { headers })
      .then((result) => result.session),
  );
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
