import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import {
  checkInAttendance,
  checkOutAttendance,
  getAttendanceQr,
  getCurrentAttendance,
  getMyAttendance,
  getMyAttendanceStats,
  regenerateAttendanceQr,
  revokeAttendanceQr,
  type Attendance,
  type AttendanceQr,
  type AttendanceStats,
  type CurrentAttendance,
} from '../lib/attendance';
import { useAuth } from '../lib/AuthContext';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

function formatDateTime(value: string | null): string {
  if (!value) return 'Not yet';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return 'In progress';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function statusTone(status: Attendance['status']) {
  if (status === 'present') return 'success' as const;
  if (status === 'left') return 'neutral' as const;
  return 'warning' as const;
}

export default function AttendancePage() {
  useDocumentTitle('Attendance');
  const { user } = useAuth();

  const [current, setCurrent] = useState<CurrentAttendance | null>(null);
  const [stats, setStats] = useState<AttendanceStats | null>(null);
  const [history, setHistory] = useState<Attendance[]>([]);
  const [qr, setQr] = useState<AttendanceQr | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const refreshing = useRef(false);

  const loadOverview = useCallback(async () => {
    const [currentResult, statsResult, historyResult] = await Promise.all([
      getCurrentAttendance(),
      getMyAttendanceStats(),
      getMyAttendance({ limit: 20 }),
    ]);
    setCurrent(currentResult);
    setStats(statsResult);
    setHistory(historyResult.items);
  }, []);

  const requestQr = useCallback(async (regenerate: boolean) => {
    if (refreshing.current) return;
    refreshing.current = true;
    setQrBusy(true);
    setQrError(null);

    try {
      const next = regenerate ? await regenerateAttendanceQr() : await getAttendanceQr();
      setQrImage(null);
      setQr(next);
      setNow(Date.now());
    } catch (caught) {
      setQrError(getErrorMessage(caught, 'Your attendance QR code could not be loaded.'));
    } finally {
      refreshing.current = false;
      setQrBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        await loadOverview();
      } catch (caught) {
        if (active) {
          setError(getErrorMessage(caught, 'Your attendance details could not be loaded.'));
        }
      }

      try {
        const next = await getAttendanceQr();
        if (active) {
          setQr(next);
          setNow(Date.now());
        }
      } catch (caught) {
        if (active) {
          setQrError(getErrorMessage(caught, 'Your attendance QR code could not be loaded.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [loadOverview]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!qr) return;

    let active = true;
    void QRCode.toDataURL(qr.token, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#070809', light: '#ffffff' },
    }).then((dataUrl) => {
      if (active) setQrImage(dataUrl);
    });

    return () => {
      active = false;
    };
  }, [qr]);

  useEffect(() => {
    if (!qr) return;

    const refreshInMs = Math.max(5_000, qr.ttlSeconds * 1_000 - 10_000);
    const timer = window.setTimeout(() => {
      void requestQr(true);
    }, refreshInMs);

    return () => window.clearTimeout(timer);
  }, [qr, requestQr]);

  const remainingSeconds = qr
    ? Math.max(0, Math.ceil((new Date(qr.expiresAt).getTime() - now) / 1_000))
    : 0;

  async function handleRegenerate() {
    setNotice(null);
    await requestQr(true);
  }

  async function handleRevoke() {
    setQrBusy(true);
    setQrError(null);
    setNotice(null);

    try {
      await revokeAttendanceQr();
      setQrImage(null);
      setQr(null);
      setNotice('Your attendance code has been revoked.');
    } catch (caught) {
      setQrError(getErrorMessage(caught, 'Your attendance code could not be revoked.'));
    } finally {
      setQrBusy(false);
    }
  }

  async function handleCheckIn() {
    if (!qr || checkingIn) return;
    setCheckingIn(true);
    setError(null);
    setNotice(null);

    try {
      await checkInAttendance(qr.token);
      await loadOverview();
      setNotice('Check-in recorded. You are now checked in.');
      await requestQr(true);
    } catch (caught) {
      setError(getErrorMessage(caught, 'Your QR code could not be checked in.'));
    } finally {
      setCheckingIn(false);
    }
  }

  async function handleCheckOut() {
    if (!current?.attendance) return;
    setCheckingOut(true);
    setError(null);
    setNotice(null);

    try {
      await checkOutAttendance(current.attendance.id);
      await loadOverview();
      setNotice('You have been checked out.');
    } catch (caught) {
      setError(getErrorMessage(caught, 'You could not be checked out. Please try again.'));
    } finally {
      setCheckingOut(false);
    }
  }

  if (loading) return <LoadingState label="Loading attendance" />;

  if (error && !current && !stats) {
    return (
      <ErrorState
        title="Attendance could not be loaded"
        message={error}
        onAction={() => window.location.reload()}
      />
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Member portal"
        title="Attendance"
        lede="Show this QR code at the front desk to check in. It refreshes automatically and only the latest code can be used."
        actions={
          <Badge tone={current?.checkedIn ? 'success' : 'neutral'}>
            {current?.checkedIn ? 'Checked in' : 'Not checked in'}
          </Badge>
        }
      />

      <div className="page-body">
        <div className="container">
          {error ? (
            <ErrorState
              title="Something needs your attention"
              message={error}
              actionLabel="Dismiss"
              onAction={() => setError(null)}
            />
          ) : null}
          {notice ? <p className="form-notice">{notice}</p> : null}

          <div className="attendance-grid">
            <Card className="attendance-qr-card">
              <div className="attendance-card__head">
                <div>
                  <h2>Your check-in code</h2>
                  <p className="cell-muted">
                    {user?.fullName ? `${user.fullName} · ` : ''}
                    Keep this screen open at the scanner.
                  </p>
                </div>
                <Badge tone={remainingSeconds > 10 ? 'success' : 'warning'}>
                  {remainingSeconds}s
                </Badge>
              </div>

              {qrError ? (
                <p className="form-error" role="alert">
                  {qrError}
                </p>
              ) : null}

              {qr ? (
                <div className="attendance-qr-frame">
                  {qrImage ? (
                    <img
                      src={qrImage}
                      width={280}
                      height={280}
                      alt="Your single-use attendance QR code"
                    />
                  ) : (
                    <span className="spinner" aria-hidden="true" />
                  )}
                </div>
              ) : (
                <p className="cell-muted">Generate a fresh code when you are ready to check in.</p>
              )}

              <div className="auth-actions">
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => void handleRegenerate()}
                  disabled={qrBusy}
                >
                  {qrBusy ? 'Refreshing...' : qr ? 'Refresh code' : 'Generate code'}
                </button>
                {qr && !current?.checkedIn ? (
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => void handleCheckIn()}
                    disabled={qrBusy || checkingIn || remainingSeconds === 0}
                  >
                    {checkingIn ? 'Checking in...' : 'Check in with code'}
                  </button>
                ) : null}
                {qr ? (
                  <button
                    type="button"
                    className="button button--ghost"
                    onClick={() => void handleRevoke()}
                    disabled={qrBusy}
                  >
                    Revoke code
                  </button>
                ) : null}
              </div>

              <p className="attendance-qr-note">
                The code expires after {qr?.ttlSeconds ?? 60} seconds. Screenshots cannot be reused
                once expired or refreshed.
              </p>
            </Card>

            <div className="attendance-side">
              <Card>
                <h2>Today</h2>
                {current?.attendance ? (
                  <div className="attendance-today">
                    <p>
                      <strong>{current.checkedIn ? 'Checked in' : 'Last visit today'}</strong>{' '}
                      <Badge tone={statusTone(current.attendance.status)}>
                        {current.attendance.status}
                      </Badge>
                    </p>
                    <dl className="account-facts">
                      <div>
                        <dt>Check-in</dt>
                        <dd>{formatDateTime(current.attendance.checkInAt)}</dd>
                      </div>
                      <div>
                        <dt>Check-out</dt>
                        <dd>{formatDateTime(current.attendance.checkOutAt)}</dd>
                      </div>
                      <div>
                        <dt>Duration</dt>
                        <dd>{formatDuration(current.attendance.durationMinutes)}</dd>
                      </div>
                      <div>
                        <dt>Branch</dt>
                        <dd>{current.attendance.branch?.name ?? '—'}</dd>
                      </div>
                    </dl>
                    {current.checkedIn ? (
                      <button
                        type="button"
                        className="button button--ghost"
                        onClick={() => void handleCheckOut()}
                        disabled={checkingOut}
                      >
                        {checkingOut ? 'Checking out...' : 'Check out'}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p>No attendance recorded today.</p>
                )}
              </Card>

              <Card>
                <h2>Your totals</h2>
                <div className="attendance-stats">
                  <div>
                    <span>Total visits</span>
                    <strong>{stats?.totalVisits ?? 0}</strong>
                  </div>
                  <div>
                    <span>This month</span>
                    <strong>{stats?.thisMonthVisits ?? 0}</strong>
                  </div>
                  <div>
                    <span>Current streak</span>
                    <strong>{stats?.currentStreak ?? 0}</strong>
                  </div>
                  <div>
                    <span>Last visit</span>
                    <strong className="attendance-stats__date">
                      {formatDateTime(stats?.lastVisitAt ?? null)}
                    </strong>
                  </div>
                </div>
              </Card>
            </div>
          </div>

          <Card>
            <h2>Recent attendance</h2>
            {history.length === 0 ? (
              <p>No visits recorded yet.</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check-in</th>
                      <th>Check-out</th>
                      <th>Duration</th>
                      <th>Branch</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td>{item.date}</td>
                        <td>{formatDateTime(item.checkInAt)}</td>
                        <td>{formatDateTime(item.checkOutAt)}</td>
                        <td>{formatDuration(item.durationMinutes)}</td>
                        <td>{item.branch?.name ?? '—'}</td>
                        <td>
                          <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
