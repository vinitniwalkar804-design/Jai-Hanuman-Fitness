import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkInAttendance,
  checkOutAttendance,
  getAttendanceQr,
  getCurrentAttendance,
  getMyAttendance,
  getMyAttendanceStats,
  regenerateAttendanceQr,
  revokeAttendanceQr,
} from './attendance';
import { apiClient } from './apiClient';
import { authApi } from './auth';

const headers = { Authorization: 'Bearer attendance-test-token' };
const qr = {
  token: 'attendance-token-0123456789abcdef',
  expiresAt: '2026-11-21T12:00:00.000Z',
  ttlSeconds: 60,
};

describe('member attendance API', () => {
  beforeEach(() => {
    vi.spyOn(authApi, 'withAuth').mockImplementation(async (operation) => operation(headers));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the bearer token when requesting a QR code', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ qr } as never);

    expect(await getAttendanceQr()).toEqual(qr);
    expect(authApi.withAuth).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/attendance/qr', { headers });
  });

  it('sends the bearer token for QR rotation and revocation', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ qr } as never);

    expect(await regenerateAttendanceQr()).toEqual(qr);
    expect(post).toHaveBeenCalledWith('/attendance/qr/regenerate', undefined, { headers });

    post.mockResolvedValue({ revoked: 2 } as never);
    expect(await revokeAttendanceQr()).toEqual({ revoked: 2 });
    expect(post).toHaveBeenCalledWith('/attendance/qr/revoke', undefined, { headers });
  });

  it('sends only the opaque token for self check-in and an owned id for checkout', async () => {
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ attendance: { id: 'attendance-1' } } as never);

    expect((await checkInAttendance(qr.token)).id).toBe('attendance-1');
    expect(post).toHaveBeenCalledWith('/attendance/check-in', { token: qr.token }, { headers });

    expect((await checkOutAttendance('attendance-1')).id).toBe('attendance-1');
    expect(post).toHaveBeenCalledWith(
      '/attendance/check-out',
      { attendanceId: 'attendance-1' },
      { headers },
    );

    expect((await checkOutAttendance()).id).toBe('attendance-1');
    expect(post).toHaveBeenLastCalledWith('/attendance/check-out', {}, { headers });
  });

  it('sends the bearer token for status, stats and filtered history', async () => {
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ checkedIn: false } as never)
      .mockResolvedValueOnce({ totalVisits: 2 } as never)
      .mockResolvedValueOnce({ items: [], pagination: { total: 0 } } as never);

    expect((await getCurrentAttendance()).checkedIn).toBe(false);
    expect((await getMyAttendanceStats()).totalVisits).toBe(2);
    expect((await getMyAttendance({ status: 'left', date: '2026-11-21' })).items).toEqual([]);

    expect(get).toHaveBeenNthCalledWith(1, '/attendance/me/current', { headers });
    expect(get).toHaveBeenNthCalledWith(2, '/attendance/me/stats', { headers });
    expect(get).toHaveBeenNthCalledWith(3, '/attendance/me?status=left&date=2026-11-21', {
      headers,
    });
  });
});
