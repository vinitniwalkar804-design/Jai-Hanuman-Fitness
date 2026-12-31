import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogApi } from '../lib/catalog';
import {
  reportsApi,
  type AttendanceAnalytics,
  type BranchComparison,
  type MembersAnalytics,
  type RevenueAnalytics,
  type SubscriptionsAnalytics,
  type TrainersAnalytics,
} from '../lib/reports';
import ReportsPage from './ReportsPage';

vi.mock('../lib/reports', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/reports')>();
  return {
    ...actual,
    reportsApi: {
      overview: vi.fn(),
      members: vi.fn(),
      subscriptions: vi.fn(),
      revenue: vi.fn(),
      attendance: vi.fn(),
      trainers: vi.fn(),
      branches: vi.fn(),
      download: vi.fn(),
    },
  };
});

vi.mock('../lib/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/catalog')>();
  return {
    ...actual,
    catalogApi: { ...actual.catalogApi, listBranches: vi.fn() },
  };
});

const range = { from: '2026-11-01', to: '2026-11-22', branchId: null };
const series = {
  daily: [
    { key: '2026-11-21', value: 100_000 },
    { key: '2026-11-22', value: 150_000 },
  ],
  weekly: [{ key: '2026-11-16', value: 250_000 }],
  monthly: [{ key: '2026-11', value: 250_000 }],
};

const members: MembersAnalytics = {
  range,
  totalMembers: 42,
  activeMembers: 35,
  inactiveMembers: 7,
  newMembers: 4,
  statusBreakdown: { active: 35, inactive: 7 },
  branchDistribution: [{ id: 'branch-1', name: 'Pune', count: 42 }],
  series,
  notes: ['Member note.'],
};

const subscriptions: SubscriptionsAnalytics = {
  range,
  activePaidSubscriptions: 30,
  pendingPaymentSubscriptions: 2,
  expiredSubscriptions: 8,
  cancelledSubscriptions: 1,
  subscriptionsCreatedInPeriod: 5,
  renewalsInPeriod: 1,
  statusBreakdown: { active: 30, pending_payment: 2 },
  periodStatusBreakdown: { active: 4, pending_payment: 1 },
  planPopularity: [{ slug: 'gold', name: 'Gold', count: 3 }],
  activeByBranch: [{ id: 'branch-1', name: 'Pune', count: 30 }],
  series,
  notes: ['Subscription note.'],
};

const revenue: RevenueAnalytics = {
  range,
  capturedPaise: 250_000,
  capturedPayments: 2,
  pendingPaise: 50_000,
  pendingPayments: 1,
  failedPayments: 1,
  refundPaise: 0,
  netCollectedPaise: 250_000,
  reconciliationRequiredPayments: 0,
  reconciliationRequiredPaise: 0,
  paymentSuccessRate: 67,
  statusBreakdown: { captured: 2, created: 1, failed: 1 },
  capturedBySubscriptionStatus: { active: 1, cancelled: 1 },
  capturedBySubscriptionAmountPaise: { active: 100_000, cancelled: 150_000 },
  branchRevenue: [{ id: 'branch-1', name: 'Pune', count: 2, amountPaise: 250_000 }],
  series,
  notes: ['Revenue note.'],
};

const attendance: AttendanceAnalytics = {
  range,
  totalVisits: 120,
  uniqueMembers: 28,
  checkedInNow: 3,
  statusBreakdown: { present: 3, left: 117 },
  branchDistribution: [{ id: 'branch-1', name: 'Pune', count: 120 }],
  peakHour: { hour: 18, visits: 20 },
  series,
  notes: ['Attendance note.'],
};

const trainers: TrainersAnalytics = {
  range,
  activeTrainers: 4,
  assignmentsStartedInPeriod: 2,
  assignmentStatusBreakdown: { active: 2 },
  sessionsInPeriod: 6,
  sessionStatusBreakdown: { completed: 5, cancelled: 1 },
  upcomingSessions: 3,
  overallUtilizationPercent: 62,
  byTrainer: [
    {
      id: 'trainer-1',
      name: 'Asha',
      branches: [{ id: 'branch-1', name: 'Pune' }],
      active: true,
      sessionCount: 4,
      statusBreakdown: { completed: 4 },
      bookedMinutes: 240,
      scheduledMinutes: 420,
      utilizationPercent: 57,
    },
  ],
  series,
  notes: ['Trainer note.'],
};

const branches: BranchComparison = {
  range,
  branches: [
    {
      id: 'branch-1',
      name: 'Pune',
      totalMembers: 42,
      activePaidSubscriptions: 30,
      capturedPaise: 250_000,
      visits: 120,
      completedSessions: 5,
    },
  ],
  notes: ['Branch note.'],
};

function renderPage() {
  return render(
    <MemoryRouter>
      <ReportsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(catalogApi.listBranches).mockResolvedValue({
    items: [
      {
        id: 'branch-1',
        name: 'Pune',
        slug: 'pune',
        addressLine1: '1 Main Road',
        addressLine2: null,
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
        country: 'India',
        phone: null,
        email: null,
        openingHours: [],
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
  });
  vi.mocked(reportsApi.members).mockResolvedValue(members);
  vi.mocked(reportsApi.subscriptions).mockResolvedValue(subscriptions);
  vi.mocked(reportsApi.revenue).mockResolvedValue(revenue);
  vi.mocked(reportsApi.attendance).mockResolvedValue(attendance);
  vi.mocked(reportsApi.trainers).mockResolvedValue(trainers);
  vi.mocked(reportsApi.branches).mockResolvedValue(branches);
  vi.mocked(reportsApi.download).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reports admin page', () => {
  it('loads KPIs, charts, comparisons and definitions', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reports & Analytics' }),
    ).toBeInTheDocument();
    expect(screen.getByText('42', { selector: '.stat-card__value' })).toBeInTheDocument();
    expect(screen.getByText('₹2,500.00', { selector: '.stat-card__value' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Captured revenue' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Subscription status' })).toBeInTheDocument();
    expect(screen.getByText('Branch comparison')).toBeInTheDocument();
    expect(screen.getByText('Revenue note.')).toBeInTheDocument();
  });

  it('applies branch filters to every report endpoint', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Branch comparison');

    await user.selectOptions(screen.getByLabelText('Branch'), 'branch-1');

    await waitFor(() =>
      expect(reportsApi.revenue).toHaveBeenCalledWith(
        expect.objectContaining({ preset: '30d', branchId: 'branch-1' }),
      ),
    );
    expect(reportsApi.members).toHaveBeenCalledWith(
      expect.objectContaining({ branchId: 'branch-1' }),
    );
  });

  it('shows a retryable error state when reports fail', async () => {
    vi.mocked(reportsApi.members).mockRejectedValueOnce(new Error('Reports unavailable'));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Reports could not be loaded');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Branch comparison')).toBeInTheDocument();
  });

  it('downloads a CSV report with the active filters', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Branch comparison');

    await user.click(screen.getByRole('button', { name: 'Payments CSV' }));

    await waitFor(() =>
      expect(reportsApi.download).toHaveBeenCalledWith('payments', { preset: '30d' }),
    );
    expect(await screen.findByText('Payments CSV downloaded.')).toBeInTheDocument();
  });
});
