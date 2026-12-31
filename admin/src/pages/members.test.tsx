import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogApi } from '../lib/catalog';
import type { Member } from '../lib/members';
import { membersApi } from '../lib/members';
import MembersPage from './MembersPage';

vi.mock('../lib/catalog', () => ({
  catalogApi: {
    listBranches: vi.fn(),
  },
}));

vi.mock('../lib/members', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/members')>();
  return {
    ...actual,
    membersApi: {
      listMembers: vi.fn(),
      getMember: vi.fn(),
      createMember: vi.fn(),
      updateMember: vi.fn(),
      setMemberStatus: vi.fn(),
    },
  };
});

const pagination = { page: 1, limit: 20, total: 1, totalPages: 1 };

const member: Member = {
  id: 'member-1',
  memberCode: 'JHF100001',
  user: {
    id: 'user-1',
    fullName: 'Neha Kulkarni',
    email: 'neha@example.com',
    phone: '+919876543210',
    role: 'member',
    isActive: true,
    isEmailVerified: true,
    lastLoginAt: null,
  },
  branch: {
    id: 'branch-1',
    name: 'Kothrud',
    slug: 'kothrud',
    city: 'Pune',
    isActive: true,
  },
  status: 'active',
  joiningDate: '2026-10-01T00:00:00.000Z',
  dateOfBirth: '1995-05-20T00:00:00.000Z',
  gender: 'female',
  heightCm: 165,
  weightKg: 62,
  goal: 'endurance',
  bloodGroup: 'B+',
  emergencyContact: {
    name: 'Ravi Rao',
    relationship: 'Sibling',
    phone: '+919876543211',
  },
  medicalNotes: 'Cleared for all activity.',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
};

function renderPage(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('members admin page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
      pagination: { ...pagination },
    });
    vi.mocked(membersApi.listMembers).mockResolvedValue({
      items: [member],
      pagination: { ...pagination },
    });
    vi.mocked(membersApi.updateMember).mockResolvedValue({ member });
    vi.mocked(membersApi.setMemberStatus).mockResolvedValue({
      member: { ...member, status: 'inactive' },
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists members with their linked account, branch, profile and status', async () => {
    renderPage(<MembersPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument();
    expect(await screen.findByText('Neha Kulkarni')).toBeInTheDocument();
    expect(screen.getByText('JHF100001')).toBeInTheDocument();
    expect(screen.getByText('neha@example.com')).toBeInTheDocument();
    expect(screen.getByText('Kothrud', { selector: 'td span' })).toBeInTheDocument();
    expect(screen.getByText('Endurance')).toBeInTheDocument();
    expect(screen.getByText('165 cm · 62 kg')).toBeInTheDocument();
    expect(screen.getByText('Active', { selector: '.badge' })).toBeInTheDocument();
  });

  it('sends status and branch filters to the member API', async () => {
    const user = userEvent.setup();
    renderPage(<MembersPage />);
    await screen.findByText('Neha Kulkarni');

    await user.selectOptions(screen.getByLabelText('Status'), 'suspended');
    await user.selectOptions(screen.getByLabelText('Branch'), 'branch-1');

    await waitFor(() =>
      expect(membersApi.listMembers).toHaveBeenLastCalledWith({
        page: 1,
        limit: 20,
        search: undefined,
        status: 'suspended',
        branchId: 'branch-1',
      }),
    );
  });

  it('edits profile fields without changing an unchanged account link', async () => {
    const user = userEvent.setup();
    renderPage(<MembersPage />);
    await screen.findByText('Neha Kulkarni');

    await user.click(screen.getByRole('button', { name: 'View / edit' }));
    const weight = screen.getByLabelText('Weight (kg)');
    await user.clear(weight);
    await user.type(weight, '70');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(membersApi.updateMember).toHaveBeenCalledWith(
        'member-1',
        expect.objectContaining({
          memberCode: 'JHF100001',
          weightKg: 70,
          medicalNotes: 'Cleared for all activity.',
        }),
      ),
    );
    expect(membersApi.setMemberStatus).not.toHaveBeenCalled();
  });

  it('confirms and applies a quick status change', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage(<MembersPage />);
    await screen.findByText('Neha Kulkarni');

    await user.click(screen.getByRole('button', { name: 'Deactivate' }));

    await waitFor(() =>
      expect(membersApi.setMemberStatus).toHaveBeenCalledWith('member-1', 'inactive'),
    );
  });
});
