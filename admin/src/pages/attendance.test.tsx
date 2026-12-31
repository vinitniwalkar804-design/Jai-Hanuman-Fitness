import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminCheckOut,
  correctAttendance,
  getAttendance,
  getAttendanceStats,
  listAttendance,
} from '../lib/attendance';
import type { Attendance, AttendanceStats } from '../lib/attendance';
import { ApiError } from '../lib/apiClient';
import { catalogApi } from '../lib/catalog';
import AttendancePage from './AttendancePage';

vi.mock('../lib/catalog', () => ({
  catalogApi: {
    listBranches: vi.fn(),
  },
}));

vi.mock('../lib/attendance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/attendance')>();
  return {
    ...actual,
    listAttendance: vi.fn(),
    getAttendance: vi.fn(),
    getAttendanceStats: vi.fn(),
    adminCheckOut: vi.fn(),
    correctAttendance: vi.fn(),
  };
});

const attendance: Attendance = {
  id: 'attendance-1',
  member: {
    id: 'member-1',
    memberCode: 'JHF-1001',
    fullName: 'Neha Kulkarni',
    email: 'neha@example.com',
    phone: '+919876543210',
  },
  branch: {
    id: 'branch-1',
    name: 'Kothrud',
    slug: 'kothrud',
    city: 'Pune',
    isActive: true,
  },
  subscriptionId: 'subscription-1',
  date: '2026-11-12',
  checkInAt: '2026-11-12T04:30:00.000Z',
  checkOutAt: null,
  durationMinutes: null,
  method: 'qr',
  status: 'present',
  source: 'admin',
  recordedBy: 'user-1',
  deviceInfo: null,
  notes: null,
  corrections: [],
  createdAt: '2026-11-12T04:30:00.000Z',
  updatedAt: '2026-11-12T04:30:00.000Z',
};

const stats: AttendanceStats = {
  from: '2026-11-12',
  to: '2026-11-12',
  totalVisits: 1,
  uniqueMembers: 1,
  currentlyCheckedIn: 1,
  averageDurationMinutes: 0,
  byBranch: [{ branchId: 'branch-1', count: 1 }],
  byDate: [{ date: '2026-11-12', count: 1 }],
};

function renderPage(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('attendance admin page', () => {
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
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(listAttendance).mockResolvedValue({
      items: [attendance],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(getAttendanceStats).mockResolvedValue(stats);
    vi.mocked(getAttendance).mockResolvedValue(attendance);
    vi.mocked(adminCheckOut).mockResolvedValue({
      ...attendance,
      status: 'left',
      checkOutAt: '2026-11-12T05:15:00.000Z',
      durationMinutes: 45,
    });
    vi.mocked(correctAttendance).mockResolvedValue({
      ...attendance,
      checkInAt: '2026-11-12T03:30:00.000Z',
      corrections: [
        {
          at: '2026-11-12T06:00:00.000Z',
          by: 'user-1',
          field: 'checkInAt',
          from: attendance.checkInAt,
          to: '2026-11-12T03:30:00.000Z',
          reason: 'Corrected arrival',
        },
      ],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows daily attendance totals and records in the table', async () => {
    renderPage(<AttendancePage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Attendance' })).toBeInTheDocument();
    expect(await screen.findByText('Neha Kulkarni')).toBeInTheDocument();
    expect(screen.getByText('JHF-1001')).toBeInTheDocument();
    expect(screen.getByText('In gym', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.getByText('Visits')).toBeInTheDocument();
    expect(screen.getByText('Unique members')).toBeInTheDocument();
    expect(screen.getByText('Open scanner')).toBeInTheDocument();
  });

  it('checks out an open visit after confirmation', async () => {
    const user = userEvent.setup();
    renderPage(<AttendancePage />);
    await screen.findByText('Neha Kulkarni');

    await user.click(screen.getByRole('button', { name: 'Check out' }));

    await waitFor(() => expect(adminCheckOut).toHaveBeenCalledWith('attendance-1'));
  });

  it('loads a record and saves an audited time correction', async () => {
    const user = userEvent.setup();
    renderPage(<AttendancePage />);
    await screen.findByText('Neha Kulkarni');

    await user.click(screen.getByRole('button', { name: 'View' }));
    expect(await screen.findByRole('heading', { name: 'Neha Kulkarni' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Check-in time (IST)'), {
      target: { value: '2026-11-12T09:00:00' },
    });
    fireEvent.change(screen.getByLabelText('Correction reason'), {
      target: { value: 'Corrected arrival' },
    });
    await user.click(screen.getByRole('button', { name: 'Save correction' }));

    await waitFor(() =>
      expect(correctAttendance).toHaveBeenCalledWith(
        'attendance-1',
        expect.objectContaining({ reason: 'Corrected arrival' }),
      ),
    );
    expect(await screen.findByText('Corrected arrival')).toBeInTheDocument();
  });

  it('shows a loading state while attendance is being fetched', () => {
    vi.mocked(listAttendance).mockReturnValue(new Promise(() => {}));

    renderPage(<AttendancePage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading attendance');
  });

  it('shows an error with a working retry action', async () => {
    vi.mocked(listAttendance)
      .mockRejectedValueOnce(new ApiError('Attendance service unavailable.', { status: 503 }))
      .mockResolvedValue({
        items: [attendance],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    const user = userEvent.setup();
    renderPage(<AttendancePage />);

    expect(
      await screen.findByRole('heading', { name: 'Attendance could not be loaded' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(listAttendance).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Neha Kulkarni')).toBeInTheDocument();
  });

  it('shows an empty state when no records match the filters', async () => {
    vi.mocked(listAttendance).mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });

    renderPage(<AttendancePage />);

    expect(await screen.findByRole('heading', { name: 'No attendance found' })).toBeInTheDocument();
  });

  it('applies status and branch filters to the attendance query', async () => {
    renderPage(<AttendancePage />);
    await screen.findByText('Neha Kulkarni');

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'left' } });
    fireEvent.change(screen.getByLabelText('Branch'), { target: { value: 'branch-1' } });

    await waitFor(() =>
      expect(listAttendance).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'left', branchId: 'branch-1', page: 1 }),
      ),
    );
  });
});
