import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/apiClient';
import {
  checkInAttendance,
  checkOutAttendance,
  getAttendanceQr,
  getCurrentAttendance,
  getMyAttendance,
  getMyAttendanceStats,
  regenerateAttendanceQr,
  revokeAttendanceQr,
} from '../lib/attendance';
import type { Attendance, CurrentAttendance } from '../lib/attendance';
import AttendancePage from './AttendancePage';

vi.mock('../lib/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1', fullName: 'Aarav Patil' } }),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,qr'),
  },
}));

vi.mock('../lib/attendance', () => ({
  getAttendanceQr: vi.fn(),
  regenerateAttendanceQr: vi.fn(),
  revokeAttendanceQr: vi.fn(),
  getCurrentAttendance: vi.fn(),
  getMyAttendanceStats: vi.fn(),
  getMyAttendance: vi.fn(),
  checkInAttendance: vi.fn(),
  checkOutAttendance: vi.fn(),
}));

const attendance: Attendance = {
  id: 'attendance-1',
  member: {
    id: 'member-1',
    memberCode: 'JHF-1001',
    fullName: 'Aarav Patil',
    email: 'aarav@example.com',
    phone: null,
  },
  branch: { id: 'branch-1', name: 'Kothrud' },
  subscriptionId: 'subscription-1',
  date: '2026-11-12',
  checkInAt: '2026-11-12T04:30:00.000Z',
  checkOutAt: null,
  durationMinutes: null,
  method: 'qr',
  status: 'present',
  source: 'self_scan',
  recordedBy: null,
  deviceInfo: null,
  notes: null,
  corrections: [],
  createdAt: '2026-11-12T04:30:00.000Z',
  updatedAt: '2026-11-12T04:30:00.000Z',
};

const checkedIn: CurrentAttendance = {
  dateKey: '2026-11-12',
  checkedIn: true,
  attendance,
};

const checkedOut: CurrentAttendance = {
  dateKey: '2026-11-12',
  checkedIn: false,
  attendance: {
    ...attendance,
    checkOutAt: '2026-11-12T05:15:00.000Z',
    durationMinutes: 45,
    status: 'left',
  },
};

const qr = {
  token: 'test-attendance-token-1234567890',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  ttlSeconds: 60,
};

function renderPage() {
  return render(<AttendancePage />);
}

describe('member attendance page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCurrentAttendance).mockResolvedValue(checkedIn);
    vi.mocked(getMyAttendanceStats).mockResolvedValue({
      totalVisits: 12,
      thisMonthVisits: 3,
      thisYearVisits: 12,
      currentStreak: 2,
      lastVisitAt: attendance.checkInAt,
    });
    vi.mocked(getMyAttendance).mockResolvedValue({
      items: [checkedOut.attendance!],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(getAttendanceQr).mockResolvedValue(qr);
    vi.mocked(regenerateAttendanceQr).mockResolvedValue({
      ...qr,
      token: 'refreshed-attendance-token-1234567890',
    });
    vi.mocked(revokeAttendanceQr).mockResolvedValue({ revoked: 1 });
    vi.mocked(checkInAttendance).mockResolvedValue(attendance);
    vi.mocked(checkOutAttendance).mockResolvedValue(checkedOut.attendance!);
  });

  it('renders the rotating QR, today status, totals and recent history', async () => {
    renderPage();

    expect(await screen.findByAltText('Your single-use attendance QR code')).toBeInTheDocument();
    expect(screen.getByText(/Aarav Patil/)).toBeInTheDocument();
    expect(screen.getByText('Total visits')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('Current streak')).toBeInTheDocument();
    expect(screen.getByText('Recent attendance')).toBeInTheDocument();
    expect(screen.getAllByText('Kothrud').length).toBeGreaterThan(0);
  });

  it('checks the member out and refreshes the overview', async () => {
    vi.mocked(getCurrentAttendance)
      .mockResolvedValueOnce(checkedIn)
      .mockResolvedValueOnce(checkedOut);

    const user = userEvent.setup();
    renderPage();

    const checkOutButton = await screen.findByRole('button', { name: 'Check out' });
    await user.click(checkOutButton);

    await waitFor(() => {
      expect(checkOutAttendance).toHaveBeenCalledWith('attendance-1');
    });
    expect(await screen.findByText('You have been checked out.')).toBeInTheDocument();
    expect(screen.getByText('Not checked in')).toBeInTheDocument();
  });

  it('shows a recoverable QR error while keeping attendance details visible', async () => {
    vi.mocked(getAttendanceQr).mockRejectedValue(
      new ApiError('Your QR is temporarily unavailable.', { status: 503, code: 'QR_UNAVAILABLE' }),
    );

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your QR is temporarily unavailable.',
    );
    expect(screen.getByRole('button', { name: 'Generate code' })).toBeInTheDocument();
    expect(screen.getByText('Total visits')).toBeInTheDocument();
  });

  it('regenerates and revokes the attendance code', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByAltText('Your single-use attendance QR code');

    await user.click(screen.getByRole('button', { name: 'Refresh code' }));
    await waitFor(() => expect(regenerateAttendanceQr).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(QRCode.toDataURL).toHaveBeenCalledWith(
        'refreshed-attendance-token-1234567890',
        expect.any(Object),
      ),
    );

    await user.click(screen.getByRole('button', { name: 'Revoke code' }));
    await waitFor(() => expect(revokeAttendanceQr).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Your attendance code has been revoked.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByAltText('Your single-use attendance QR code')).not.toBeInTheDocument(),
    );
  });

  it('checks in with the member QR code and refreshes the status', async () => {
    vi.mocked(getCurrentAttendance).mockResolvedValueOnce(checkedOut).mockResolvedValue(checkedIn);
    const user = userEvent.setup();
    renderPage();

    const checkInButton = await screen.findByRole('button', { name: 'Check in with code' });
    expect(checkInButton).toBeEnabled();
    await user.click(checkInButton);

    await waitFor(() => expect(checkInAttendance).toHaveBeenCalledWith(qr.token));
    expect(
      await screen.findByText('Check-in recorded. You are now checked in.'),
    ).toBeInTheDocument();
    expect((await screen.findAllByText('Checked in')).length).toBeGreaterThan(0);
  });

  it('shows a clear error when the QR code cannot be checked in', async () => {
    vi.mocked(getCurrentAttendance).mockResolvedValue(checkedOut);
    vi.mocked(checkInAttendance).mockRejectedValue(
      new ApiError('This QR code has expired.', { status: 410, code: 'QR_EXPIRED' }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Check in with code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This QR code has expired.');
  });

  it('shows an empty state when no visits are recorded', async () => {
    vi.mocked(getMyAttendance).mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });

    renderPage();

    expect(await screen.findByText('No visits recorded yet.')).toBeInTheDocument();
  });

  it('shows a fatal error state when attendance cannot be loaded', async () => {
    vi.mocked(getCurrentAttendance).mockRejectedValue(
      new ApiError('Attendance service unavailable.', { status: 503, code: 'SERVICE_UNAVAILABLE' }),
    );

    renderPage();

    expect(
      await screen.findByRole('heading', { name: 'Attendance could not be loaded' }),
    ).toBeInTheDocument();
  });
});
