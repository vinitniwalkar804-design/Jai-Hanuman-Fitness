import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/apiClient';
import { plansApi } from '../lib/plans';
import MembershipPage from './MembershipPage';

vi.mock('../lib/plans', () => ({
  plansApi: {
    list: vi.fn(),
  },
}));

const pagination = { page: 1, limit: 100, total: 1, totalPages: 1 };

function renderPage() {
  return render(
    <MemoryRouter>
      <MembershipPage />
    </MemoryRouter>,
  );
}

describe('membership page', () => {
  beforeEach(() => {
    vi.mocked(plansApi.list).mockResolvedValue({
      items: [
        {
          id: 'plan-1',
          name: 'Monthly',
          slug: 'monthly',
          description: 'Full gym access for one month.',
          durationDays: 30,
          pricePaise: 150000,
          currency: 'INR',
          features: ['Gym floor access', 'Induction session'],
          allBranches: false,
          branches: [{ id: 'branch-1', name: 'Kothrud', slug: 'kothrud', city: 'Pune' }],
          displayOrder: 1,
        },
      ],
      pagination,
    });
  });

  it('renders published plans with pricing, features and branch availability', async () => {
    renderPage();

    expect(await screen.findByText('Monthly')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('Gym floor access')).toBeInTheDocument();
    expect(screen.getByText('Available at Kothrud')).toBeInTheDocument();
    expect(screen.getByText('Live pricing')).toBeInTheDocument();
  });

  it('shows an empty state when no plans are published', async () => {
    vi.mocked(plansApi.list).mockResolvedValue({
      items: [],
      pagination: { ...pagination, total: 0, totalPages: 0 },
    });

    renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Plans are being finalised' }),
    ).toBeInTheDocument();
    expect(screen.getByText('No plans published')).toBeInTheDocument();
  });

  it('offers a retry when plan loading fails', async () => {
    vi.mocked(plansApi.list).mockRejectedValueOnce(
      new ApiError('Plans are temporarily unavailable.', { status: 503, code: 'UNAVAILABLE' }),
    );

    renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Plans could not be loaded' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('Pricing unavailable')).toBeInTheDocument();
  });
});
