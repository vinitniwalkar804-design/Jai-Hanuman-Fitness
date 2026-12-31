import { ApiError, apiClient } from './apiClient';
import { adminAuthApi } from './auth';
import { env } from './env';

export type AnalyticsPreset = 'today' | '7d' | '30d' | 'this_month' | 'last_month' | 'custom';
export type ReportKind =
  'members' | 'subscriptions' | 'payments' | 'attendance' | 'trainers' | 'branches';

export interface AnalyticsFilters {
  preset: AnalyticsPreset;
  from?: string;
  to?: string;
  branchId?: string;
}

export interface TimePoint {
  key: string;
  value: number;
}

export interface TimeSeries {
  daily: TimePoint[];
  weekly: TimePoint[];
  monthly: TimePoint[];
}

export interface AnalyticsRange {
  from: string;
  to: string;
  branchId: string | null;
}

export interface KpiOverview {
  range: AnalyticsRange;
  kpis: {
    totalMembers: number;
    activeMembers: number;
    newMembers: number;
    activePaidSubscriptions: number;
    pendingPaymentSubscriptions: number;
    capturedPaise: number;
    netCollectedPaise: number;
    visits: number;
    checkedInNow: number;
    activeTrainers: number;
    upcomingSessions: number;
  };
}

export interface MembersAnalytics {
  range: AnalyticsRange;
  totalMembers: number;
  activeMembers: number;
  inactiveMembers: number;
  newMembers: number;
  statusBreakdown: Record<string, number>;
  branchDistribution: Array<{ id: string; name: string; count: number }>;
  series: TimeSeries;
  notes: string[];
}

export interface SubscriptionsAnalytics {
  range: AnalyticsRange;
  activePaidSubscriptions: number;
  pendingPaymentSubscriptions: number;
  expiredSubscriptions: number;
  cancelledSubscriptions: number;
  subscriptionsCreatedInPeriod: number;
  renewalsInPeriod: number;
  statusBreakdown: Record<string, number>;
  periodStatusBreakdown: Record<string, number>;
  planPopularity: Array<{ slug: string; name: string; count: number }>;
  activeByBranch: Array<{ id: string; name: string; count: number }>;
  series: TimeSeries;
  notes: string[];
}

export interface RevenueAnalytics {
  range: AnalyticsRange;
  capturedPaise: number;
  capturedPayments: number;
  pendingPaise: number;
  pendingPayments: number;
  failedPayments: number;
  refundPaise: number;
  netCollectedPaise: number;
  reconciliationRequiredPayments: number;
  reconciliationRequiredPaise: number;
  paymentSuccessRate: number;
  statusBreakdown: Record<string, number>;
  capturedBySubscriptionStatus: Record<string, number>;
  capturedBySubscriptionAmountPaise: Record<string, number>;
  branchRevenue: Array<{ id: string; name: string; count: number; amountPaise: number }>;
  series: TimeSeries;
  notes: string[];
}

export interface AttendanceAnalytics {
  range: AnalyticsRange;
  totalVisits: number;
  uniqueMembers: number;
  checkedInNow: number;
  statusBreakdown: Record<string, number>;
  branchDistribution: Array<{ id: string; name: string; count: number }>;
  peakHour: { hour: number; visits: number } | null;
  series: TimeSeries;
  notes: string[];
}

export interface TrainerAnalyticsRow {
  id: string;
  name: string;
  branches: Array<{ id: string; name: string }>;
  active: boolean;
  sessionCount: number;
  statusBreakdown: Record<string, number>;
  bookedMinutes: number;
  scheduledMinutes: number;
  utilizationPercent: number | null;
}

export interface TrainersAnalytics {
  range: AnalyticsRange;
  activeTrainers: number;
  assignmentsStartedInPeriod: number;
  assignmentStatusBreakdown: Record<string, number>;
  sessionsInPeriod: number;
  sessionStatusBreakdown: Record<string, number>;
  upcomingSessions: number;
  overallUtilizationPercent: number | null;
  byTrainer: TrainerAnalyticsRow[];
  series: TimeSeries;
  notes: string[];
}

export interface BranchComparison {
  range: AnalyticsRange;
  branches: Array<{
    id: string;
    name: string;
    totalMembers: number;
    activePaidSubscriptions: number;
    capturedPaise: number;
    visits: number;
    completedSessions: number;
  }>;
  notes: string[];
}

function queryString(filters: AnalyticsFilters): string {
  const params = new URLSearchParams({ preset: filters.preset });
  if (filters.from && filters.to) {
    params.set('from', filters.from);
    params.set('to', filters.to);
  }
  if (filters.branchId) {
    params.set('branchId', filters.branchId);
  }
  return params.toString();
}

function get<T>(path: string, filters: AnalyticsFilters): Promise<T> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<T>(`/analytics/${path}?${queryString(filters)}`, { headers }),
  );
}

export const reportsApi = {
  overview(filters: AnalyticsFilters): Promise<KpiOverview> {
    return get<KpiOverview>('overview', filters);
  },
  members(filters: AnalyticsFilters): Promise<MembersAnalytics> {
    return get<MembersAnalytics>('members', filters);
  },
  subscriptions(filters: AnalyticsFilters): Promise<SubscriptionsAnalytics> {
    return get<SubscriptionsAnalytics>('subscriptions', filters);
  },
  revenue(filters: AnalyticsFilters): Promise<RevenueAnalytics> {
    return get<RevenueAnalytics>('revenue', filters);
  },
  attendance(filters: AnalyticsFilters): Promise<AttendanceAnalytics> {
    return get<AttendanceAnalytics>('attendance', filters);
  },
  trainers(filters: AnalyticsFilters): Promise<TrainersAnalytics> {
    return get<TrainersAnalytics>('trainers', filters);
  },
  branches(filters: AnalyticsFilters): Promise<BranchComparison> {
    return get<BranchComparison>('branches', filters);
  },
  async download(kind: ReportKind, filters: AnalyticsFilters): Promise<void> {
    const csv = await adminAuthApi.withAuth(async (headers) => {
      const baseUrl = env.apiBaseUrl.trim().replace(/\/+$/, '');
      if (!baseUrl) {
        throw new ApiError('The API base URL is not configured. Set VITE_API_BASE_URL.', {
          code: 'API_NOT_CONFIGURED',
        });
      }

      const response = await fetch(
        `${baseUrl}/analytics/reports/${kind}.csv?${queryString(filters)}`,
        {
          method: 'GET',
          credentials: 'include',
          headers: { ...headers, Accept: 'text/csv' },
        },
      );

      if (!response.ok) {
        throw new ApiError(`The ${kind} report could not be downloaded.`, {
          status: response.status,
          code: 'REPORT_DOWNLOAD_FAILED',
        });
      }

      return response.text();
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${kind}-report-${filters.from ?? filters.preset}-to-${
      filters.to ?? filters.preset
    }.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
