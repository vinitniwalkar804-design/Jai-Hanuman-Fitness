import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/apiClient';
import { manualCheckIn, scanAttendance } from '../lib/attendance';
import type { Attendance } from '../lib/attendance';
import { catalogApi } from '../lib/catalog';
import { membersApi } from '../lib/members';
import type { Member } from '../lib/members';
import AttendanceScannerPage from './AttendanceScannerPage';

const scannerMocks = vi.hoisted(() => ({
  decodeFromConstraints: vi.fn(),
}));

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints = scannerMocks.decodeFromConstraints;
  },
}));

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
      ...actual.membersApi,
      listMembers: vi.fn(),
    },
  };
});

vi.mock('../lib/attendance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/attendance')>();
  return {
    ...actual,
    scanAttendance: vi.fn(),
    manualCheckIn: vi.fn(),
  };
});

const member: Member = {
  id: 'member-1',
  memberCode: 'JHF-1001',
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
  dateOfBirth: null,
  gender: null,
  heightCm: null,
  weightKg: null,
  goal: null,
  bloodGroup: null,
  emergencyContact: null,
  medicalNotes: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
};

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
  method: 'manual',
  status: 'present',
  source: 'admin',
  recordedBy: 'user-1',
  deviceInfo: null,
  notes: 'Front desk',
  corrections: [],
  createdAt: '2026-11-12T04:30:00.000Z',
  updatedAt: '2026-11-12T04:30:00.000Z',
};

function renderPage() {
  return render(
    <MemoryRouter>
      <AttendanceScannerPage />
    </MemoryRouter>,
  );
}

type ScanCallback = (
  result: { getText: () => string } | null,
  error: unknown,
  controls: { stop: () => void },
) => void;

function cameraCallback(): ScanCallback {
  const call = scannerMocks.decodeFromConstraints.mock.calls[0];
  if (!call) {
    throw new Error('The camera was not started.');
  }
  return call[2] as ScanCallback;
}

describe('attendance scanner page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scannerMocks.decodeFromConstraints.mockResolvedValue({ stop: vi.fn() });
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
    vi.mocked(membersApi.listMembers).mockResolvedValue({
      items: [member],
      pagination: { page: 1, limit: 5, total: 1, totalPages: 1 },
    });
    vi.mocked(scanAttendance).mockResolvedValue(attendance);
    vi.mocked(manualCheckIn).mockResolvedValue(attendance);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('searches for an active member and records a manual check-in', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Find member'), 'Neha');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    const result = await screen.findByRole('button', { name: /Neha Kulkarni/ });
    await user.click(result);

    await user.click(screen.getByRole('button', { name: 'Record check-in' }));

    await waitFor(() =>
      expect(manualCheckIn).toHaveBeenCalledWith({
        memberId: 'member-1',
        branchId: 'branch-1',
        checkInAt: undefined,
        notes: undefined,
      }),
    );
    expect(await screen.findByText('Check-in recorded')).toBeInTheDocument();
  });

  it('accepts a manual token when the camera is unavailable', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Manual QR token'), 'manual-attendance-token-1234567890');
    await user.click(screen.getByRole('button', { name: 'Check in token' }));

    await waitFor(() =>
      expect(scanAttendance).toHaveBeenCalledWith('manual-attendance-token-1234567890'),
    );
    expect(await screen.findByText('Check-in recorded')).toBeInTheDocument();
  });

  it('submits a camera scan once and ignores duplicate frames', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Start camera' }));
    await waitFor(() => expect(scannerMocks.decodeFromConstraints).toHaveBeenCalled());

    const callback = cameraCallback();
    const controls = { stop: vi.fn() };
    callback({ getText: () => 'camera-attendance-token-1234567890' }, null, controls);
    callback({ getText: () => 'duplicate-attendance-token-1234567890' }, null, controls);

    await waitFor(() =>
      expect(scanAttendance).toHaveBeenCalledWith('camera-attendance-token-1234567890'),
    );
    expect(scanAttendance).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Check-in recorded')).toBeInTheDocument();
  });

  it('explains camera permission denial and keeps the manual fallback available', async () => {
    const permissionError = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    scannerMocks.decodeFromConstraints.mockRejectedValueOnce(permissionError);
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Start camera' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Camera permission was denied.');
    expect(screen.getByLabelText('Manual QR token')).toBeInTheDocument();
  });

  it('shows the server validation message when a manual token is rejected', async () => {
    vi.mocked(scanAttendance).mockRejectedValue(
      new ApiError('This QR code has expired.', { status: 410, code: 'QR_EXPIRED' }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(
      screen.getByLabelText('Manual QR token'),
      'expired-attendance-token-1234567890',
    );
    await user.click(screen.getByRole('button', { name: 'Check in token' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This QR code has expired.');
    expect(screen.queryByText('Check-in recorded')).not.toBeInTheDocument();
  });
});
