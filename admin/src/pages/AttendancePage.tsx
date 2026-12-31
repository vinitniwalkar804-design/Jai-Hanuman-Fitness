import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { StatCard } from '../components/ui/StatCard';
import {
  adminCheckOut,
  correctAttendance,
  getAttendance,
  getAttendanceStats,
  listAttendance,
} from '../lib/attendance';
import type {
  Attendance,
  AttendanceCorrectionInput,
  AttendancePagination,
  AttendanceStats,
  AttendanceStatus,
} from '../lib/attendance';
import { catalogApi } from '../lib/catalog';
import type { BranchOption } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'In gym',
  left: 'Checked out',
  invalid: 'Invalid',
};

const METHOD_LABELS: Record<Attendance['method'], string> = {
  qr: 'QR',
  manual: 'Manual',
  auto: 'Auto',
};

function istTodayKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
}

function formatTime(value: string | null): string {
  if (!value) {
    return '—';
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatMinutes(value: number | null): string {
  if (value === null) {
    return '—';
  }
  if (value < 60) {
    return `${value} min`;
  }
  return `${Math.floor(value / 60)}h ${value % 60}m`;
}

const IST_OFFSET_MINUTES = 330;

function toIstInput(value: string): string {
  const date = new Date(new Date(value).getTime() + IST_OFFSET_MINUTES * 60_000);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function fromIstInput(value: string): string {
  const [datePart, timePart] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, minutes, seconds = 0] = timePart.split(':').map(Number);
  return new Date(
    Date.UTC(year, month - 1, day, hours, minutes, seconds) - IST_OFFSET_MINUTES * 60_000,
  ).toISOString();
}

function isChanged(next: string, previous: string | null): boolean {
  if (!previous) {
    return true;
  }
  return Math.abs(new Date(fromIstInput(next)).getTime() - new Date(previous).getTime()) > 1000;
}

export default function AttendancePage() {
  useDocumentTitle('Attendance');

  const [date, setDate] = useState(istTodayKey());
  const [status, setStatus] = useState<AttendanceStatus | ''>('');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [items, setItems] = useState<Attendance[]>([]);
  const [pagination, setPagination] = useState<AttendancePagination | null>(null);
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<AttendanceStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<Attendance | null>(null);
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');

  useEffect(() => {
    let cancelled = false;

    catalogApi
      .listBranches({ limit: 100 })
      .then((result) => {
        if (!cancelled) {
          setBranches(result.items.filter((branch) => branch.isActive));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBranches([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [list, summary] = await Promise.all([
          listAttendance({
            page,
            limit: 20,
            date,
            status: status || undefined,
            branchId: branchId || undefined,
          }),
          getAttendanceStats({ date, branchId: branchId || undefined }),
        ]);

        if (!cancelled) {
          setItems(list.items);
          setPagination(list.pagination);
          setStats(summary);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(getErrorMessage(loadError, 'Failed to load attendance.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [date, status, branchId, page, reloadKey]);

  async function openDetail(id: string) {
    setBusyId(id);
    setActionError(null);

    try {
      const detail = await getAttendance(id);
      setSelected(detail);
      setEditCheckIn(toIstInput(detail.checkInAt));
      setEditCheckOut(detail.checkOutAt ? toIstInput(detail.checkOutAt) : '');
      setEditNotes(detail.notes ?? '');
      setEditReason('');
    } catch (detailError) {
      setActionError(getErrorMessage(detailError, 'Failed to load the attendance record.'));
    } finally {
      setBusyId(null);
    }
  }

  function syncSelected(detail: Attendance) {
    setSelected(detail);
    setEditCheckIn(toIstInput(detail.checkInAt));
    setEditCheckOut(detail.checkOutAt ? toIstInput(detail.checkOutAt) : '');
    setEditNotes(detail.notes ?? '');
    setEditReason('');
  }

  async function onCheckOut(attendance: Attendance) {
    if (!window.confirm(`Check out ${attendance.member?.fullName ?? 'this member'} now?`)) {
      return;
    }

    setBusyId(attendance.id);
    setActionError(null);

    try {
      const updated = await adminCheckOut(attendance.id);
      if (selected?.id === updated.id) {
        syncSelected(updated);
      }
      setReloadKey((key) => key + 1);
    } catch (checkoutError) {
      setActionError(getErrorMessage(checkoutError, 'The member could not be checked out.'));
    } finally {
      setBusyId(null);
    }
  }

  async function onCorrect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      return;
    }

    const payload: AttendanceCorrectionInput = {};

    if (editCheckIn && isChanged(editCheckIn, selected.checkInAt)) {
      payload.checkInAt = fromIstInput(editCheckIn);
    }
    if (editCheckOut && isChanged(editCheckOut, selected.checkOutAt)) {
      payload.checkOutAt = fromIstInput(editCheckOut);
    }
    if (editNotes.trim() !== (selected.notes ?? '')) {
      payload.notes = editNotes.trim();
    }
    if (editReason.trim()) {
      payload.reason = editReason.trim();
    }

    if (Object.keys(payload).length === 0) {
      setActionError('Change a time or note before saving a correction.');
      return;
    }
    if ((payload.checkInAt || payload.checkOutAt) && !payload.reason) {
      setActionError('A reason is required when correcting attendance times.');
      return;
    }

    setBusyId(selected.id);
    setActionError(null);

    try {
      const updated = await correctAttendance(selected.id, payload);
      syncSelected(updated);
      setReloadKey((key) => key + 1);
    } catch (correctionError) {
      setActionError(getErrorMessage(correctionError, 'The correction could not be saved.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="page">
      <PageHeader
        eyebrow="Operations"
        title="Attendance"
        lede="Review daily check-ins, close open visits, correct records and open the QR scanner."
        actions={
          <Link className="button button--small" to="/attendance/scanner">
            Open scanner
          </Link>
        }
      />

      {actionError ? (
        <div className="alert alert--error" role="alert">
          {actionError}
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label="Visits"
          value={stats ? String(stats.totalVisits) : '—'}
          hint="Recorded for the selected day"
        />
        <StatCard
          label="Unique members"
          value={stats ? String(stats.uniqueMembers) : '—'}
          hint="Members with at least one visit"
        />
        <StatCard
          label="In gym now"
          value={stats ? String(stats.currentlyCheckedIn) : '—'}
          hint="Open visits without a checkout"
        />
        <StatCard
          label="Avg duration"
          value={stats ? formatMinutes(stats.averageDurationMinutes) : '—'}
          hint="Closed visits only"
        />
      </div>

      {selected ? (
        <Panel className="attendance-detail">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">Attendance record</p>
              <h2>
                {selected.member?.fullName ?? selected.member?.memberCode ?? 'Unknown member'}
              </h2>
              <p className="cell-muted">
                {selected.branch?.name ?? 'Branch unavailable'} ·{' '}
                {formatDateTime(selected.checkInAt)}
              </p>
            </div>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => setSelected(null)}
            >
              Close
            </button>
          </div>

          <div className="attendance-detail__grid">
            <div className="detail-note">
              <span>Member code</span>
              <strong>{selected.member?.memberCode ?? '—'}</strong>
            </div>
            <div className="detail-note">
              <span>Check-in</span>
              <strong>{formatTime(selected.checkInAt)}</strong>
            </div>
            <div className="detail-note">
              <span>Check-out</span>
              <strong>{formatTime(selected.checkOutAt)}</strong>
            </div>
            <div className="detail-note">
              <span>Duration</span>
              <strong>{formatMinutes(selected.durationMinutes)}</strong>
            </div>
            <div className="detail-note">
              <span>Method</span>
              <strong>{METHOD_LABELS[selected.method]}</strong>
            </div>
            <div className="detail-note">
              <span>Source</span>
              <strong>{selected.source.replaceAll('_', ' ')}</strong>
            </div>
          </div>

          <form className="form-grid attendance-correction" onSubmit={onCorrect}>
            <FormField
              label="Check-in time (IST)"
              type="datetime-local"
              step="1"
              value={editCheckIn}
              onChange={(event) => setEditCheckIn(event.target.value)}
            />
            <FormField
              label="Check-out time (IST)"
              type="datetime-local"
              step="1"
              value={editCheckOut}
              onChange={(event) => setEditCheckOut(event.target.value)}
              hint="Leave blank while the visit is still open."
            />
            <TextAreaField
              label="Notes"
              value={editNotes}
              onChange={(event) => setEditNotes(event.target.value)}
              rows={2}
              placeholder="Optional attendance notes"
            />
            <TextAreaField
              label="Correction reason"
              value={editReason}
              onChange={(event) => setEditReason(event.target.value)}
              rows={2}
              placeholder="Required when a time changes"
            />
            <div className="form-actions form-field--wide">
              <button
                type="submit"
                className="button button--small"
                disabled={busyId === selected.id}
              >
                {busyId === selected.id ? 'Saving…' : 'Save correction'}
              </button>
            </div>
          </form>

          <div className="attendance-corrections">
            <h3>Correction history</h3>
            {selected.corrections.length === 0 ? (
              <p className="cell-muted">No corrections recorded.</p>
            ) : (
              <ul className="attendance-corrections__list">
                {selected.corrections.map((entry, index) => (
                  <li key={`${entry.at}-${entry.field}-${index}`}>
                    <span>{formatDateTime(entry.at)}</span>
                    <strong>{entry.field}</strong>
                    <span>
                      {formatTime(entry.from)} → {formatTime(entry.to)}
                    </span>
                    {entry.reason ? <span className="cell-muted">{entry.reason}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      ) : null}

      <Panel>
        <div className="catalog-toolbar">
          <FormField
            label="Date"
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as AttendanceStatus | '');
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Branch"
            value={branchId}
            onChange={(event) => {
              setBranchId(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
        </div>

        {loading ? (
          <LoadingState label="Loading attendance" />
        ) : error ? (
          <ErrorState
            title="Attendance could not be loaded"
            message={error}
            onAction={() => setReloadKey((key) => key + 1)}
          />
        ) : items.length === 0 ? (
          <div className="empty-state">
            <h2>No attendance found</h2>
            <p>Try another date, status or branch.</p>
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Check-in</th>
                  <th scope="col">Check-out</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Status</th>
                  <th scope="col">Method</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((attendance) => {
                  const busy = busyId === attendance.id;

                  return (
                    <tr key={attendance.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{attendance.member?.fullName ?? 'Unknown member'}</strong>
                          <span className="cell-muted">{attendance.member?.memberCode ?? '—'}</span>
                        </div>
                      </td>
                      <td>{attendance.branch?.name ?? '—'}</td>
                      <td>{formatTime(attendance.checkInAt)}</td>
                      <td>{formatTime(attendance.checkOutAt)}</td>
                      <td>{formatMinutes(attendance.durationMinutes)}</td>
                      <td>
                        <Badge tone={attendance.status === 'present' ? 'brand' : 'neutral'}>
                          {STATUS_LABELS[attendance.status]}
                        </Badge>
                      </td>
                      <td>{METHOD_LABELS[attendance.method]}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            disabled={busy}
                            onClick={() => void openDetail(attendance.id)}
                          >
                            View
                          </button>
                          {attendance.status === 'present' && !attendance.checkOutAt ? (
                            <button
                              type="button"
                              className="button button--small"
                              disabled={busy}
                              onClick={() => void onCheckOut(attendance)}
                            >
                              Check out
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.totalPages > 1 ? (
          <div className="pagination-bar">
            <p className="cell-muted">
              Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
            </p>
            <div className="row-actions">
              <button
                type="button"
                className="button button--ghost button--small"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="button button--ghost button--small"
                disabled={page >= pagination.totalPages || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </Panel>
    </section>
  );
}
