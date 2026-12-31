import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogApi } from '../lib/catalog';
import BranchesPage from './BranchesPage';
import PlansPage from './PlansPage';
import TrainersPage from './TrainersPage';

vi.mock('../lib/catalog', () => ({
  catalogApi: {
    listBranches: vi.fn(),
    listTrainers: vi.fn(),
    listPlans: vi.fn(),
  },
}));

const pagination = { page: 1, limit: 20, total: 1, totalPages: 1 };

function renderPage(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('catalog admin pages', () => {
  beforeEach(() => {
    vi.mocked(catalogApi.listBranches).mockResolvedValue({
      items: [
        {
          id: 'branch-1',
          name: 'Kothrud',
          slug: 'kothrud',
          addressLine1: '12 Main Road',
          addressLine2: null,
          city: 'Pune',
          state: 'Maharashtra',
          pincode: '411038',
          country: 'India',
          phone: null,
          email: null,
          openingHours: [],
          isActive: true,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-02T00:00:00.000Z',
        },
      ],
      pagination,
    });
    vi.mocked(catalogApi.listTrainers).mockResolvedValue({
      items: [
        {
          id: 'trainer-1',
          user: {
            id: 'user-1',
            fullName: 'Asha Rao',
            email: 'asha@example.com',
            role: 'trainer',
            isActive: true,
            isEmailVerified: true,
          },
          branches: [],
          bio: 'Strength coach',
          specializations: ['Strength'],
          experienceYears: 6,
          photoUrl: null,
          isActive: true,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-02T00:00:00.000Z',
        },
      ],
      pagination,
    });
    vi.mocked(catalogApi.listPlans).mockResolvedValue({
      items: [
        {
          id: 'plan-1',
          name: 'Monthly',
          slug: 'monthly',
          description: 'Full gym access for one month.',
          durationDays: 30,
          pricePaise: 150000,
          currency: 'INR',
          branchIds: [],
          branches: [],
          features: ['Gym floor access'],
          displayOrder: 1,
          isActive: true,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-02T00:00:00.000Z',
        },
      ],
      pagination,
    });
  });

  it('lists branches with status and address', async () => {
    renderPage(<BranchesPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Branches' })).toBeInTheDocument();
    expect(await screen.findByText('Kothrud')).toBeInTheDocument();
    expect(screen.getByText(/Pune, Maharashtra 411038/)).toBeInTheDocument();
    expect(screen.getByText('Active', { selector: '.badge' })).toBeInTheDocument();
  });

  it('lists trainers with their linked account', async () => {
    renderPage(<TrainersPage />);

    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    expect(screen.getByText('6 years')).toBeInTheDocument();
  });

  it('lists plans with formatted pricing and availability', async () => {
    renderPage(<PlansPage />);

    expect(await screen.findByText('Monthly')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('All branches')).toBeInTheDocument();
  });
});
