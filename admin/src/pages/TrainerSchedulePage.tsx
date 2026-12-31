import { useEffect, useState, type FormEvent } from 'react';
import { FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { catalogApi } from '../lib/catalog';
import type { BranchOption, Pagination } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import {
  createTrainingSession,
  listTrainingSessions,
  listTrainingTrainers,
  parseRescheduleInput,
  rescheduleTrainingSession,
  updateTrainingSessionStatus,
  type TrainingSession,
  type TrainingSessionStatus,
  type TrainerCard,
} from '../lib/training';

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

function minutesToTime(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

function formatSessionTime(session: TrainingSession): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(session.startsAt));
}

const STATUS_LABELS: Record<TrainingSessionStatus, string> = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  missed: 'Missed',
};

export default function TrainerSchedulePage() {
  useDocumentTitle('Trainer schedule');

  const [trainers, setTrainers] = useState<TrainerCard[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [items, setItems] = useState<TrainingSession[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [bookingDate, setBookingDate] = useState(istTodayKey());
  const [dateKey, setDateKey] = useState(istTodayKey());
  const [status, setStatus] = useState<TrainingSessionStatus | ''>('');
  const [memberId, setMemberId] = useState('');
  const [trainerId, setTrainerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      catalogApi.listBranches({ page: 1, limit: 100 }),
      listTrainingTrainers({ page: 1, limit: 100 }),
    ])
      .then(([branchResult, trainerResult]) => {
        if (cancelled) return;
        setError(null);
        setBranches(branchResult.items.filter((branch) => branch.isActive));
        setTrainers(trainerResult.items.filter((trainer) => trainer.isActive));
        setTrainerId((current) => current || trainerResult.items[0]?.id || '');
        setBranchId((current) => current || branchResult.items[0]?.id || '');
      })
      .catch((loadError) => {
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load schedule options.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    listTrainingSessions({
      page,
      limit: 20,
      dateKey: dateKey || undefined,
      status: status || undefined,
    })
      .then((result) => {
        if (cancelled) return;
        setError(null);
        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((loadError) => {
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load sessions.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, dateKey, status, reloadKey]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedStart = parseRescheduleInput(bookingDate, startTime);
    if (!parsedStart) {
      setActionError('Enter a valid date (YYYY-MM-DD) and time (HH:mm).');
      return;
    }

    setSaving(true);
    setActionError(null);
    try {
      await createTrainingSession({
        memberId: memberId.trim(),
        trainerId,
        branchId,
        dateKey: parsedStart.dateKey,
        startMinute: parsedStart.startMinute,
        durationMinutes: Number(durationMinutes),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setNotes('');
      setReloadKey((value) => value + 1);
    } catch (createError) {
      setActionError(getErrorMessage(createError, 'Failed to create session.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleStatus(session: TrainingSession, nextStatus: TrainingSession['status']) {
    setActionError(null);
    const reason =
      nextStatus === 'cancelled'
        ? (window.prompt('Cancellation reason (optional):') ?? undefined)
        : undefined;
    try {
      await updateTrainingSessionStatus(session.id, {
        status: nextStatus as 'confirmed' | 'completed' | 'cancelled' | 'missed',
        ...(reason ? { reason } : {}),
      });
      setReloadKey((value) => value + 1);
    } catch (statusError) {
      setActionError(getErrorMessage(statusError, 'Failed to update session.'));
    }
  }

  async function handleReschedule(session: TrainingSession) {
    const nextDate = window.prompt('New date (YYYY-MM-DD):', session.dateKey);
    if (!nextDate) return;
    const nextTime = window.prompt('New start time (HH:mm):', minutesToTime(session.startMinute));
    if (!nextTime) return;
    const parsed = parseRescheduleInput(nextDate, nextTime);
    if (!parsed) {
      setActionError('Enter a valid date (YYYY-MM-DD) and time (HH:mm).');
      return;
    }
    const reason = window.prompt('Reason (optional):') ?? undefined;

    setActionError(null);
    try {
      await rescheduleTrainingSession(session.id, {
        ...parsed,
        ...(reason ? { reason } : {}),
      });
      setReloadKey((value) => value + 1);
    } catch (rescheduleError) {
      setActionError(getErrorMessage(rescheduleError, 'Failed to reschedule session.'));
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Trainer schedule"
        lede="Book personal-training sessions, manage requests, reschedule slots, and review the daily timetable."
      />

      {actionError ? <p className="alert alert--error">{actionError}</p> : null}

      <Panel>
        <div className="catalog-form__heading">
          <h2>Book a session</h2>
        </div>
        <form className="form-grid" onSubmit={(event) => void handleCreate(event)}>
          <FormField
            label="Member ID"
            value={memberId}
            onChange={(event) => setMemberId(event.target.value)}
            pattern="[a-fA-F0-9]{24}"
            placeholder="Member profile ID"
            required
          />
          <SelectField
            label="Trainer"
            value={trainerId}
            onChange={(event) => setTrainerId(event.target.value)}
            required
          >
            <option value="">Select a trainer</option>
            {trainers.map((trainer) => (
              <option key={trainer.id} value={trainer.id}>
                {trainer.user?.fullName ?? 'Unnamed trainer'}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Branch"
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
            required
          >
            <option value="">Select a branch</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
          <FormField
            label="Date"
            type="date"
            value={bookingDate}
            onChange={(event) => setBookingDate(event.target.value)}
            required
          />
          <FormField
            label="Start time"
            type="time"
            value={startTime}
            onChange={(event) => setStartTime(event.target.value)}
            required
          />
          <SelectField
            label="Duration"
            value={durationMinutes}
            onChange={(event) => setDurationMinutes(Number(event.target.value))}
          >
            <option value={30}>30 minutes</option>
            <option value={45}>45 minutes</option>
            <option value={60}>60 minutes</option>
            <option value={90}>90 minutes</option>
          </SelectField>
          <TextAreaField
            label="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
          />
          <div className="form-actions">
            <button type="submit" className="button button--primary" disabled={saving}>
              {saving ? 'Booking…' : 'Book session'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel>
        <div className="catalog-form__heading">
          <h2>Sessions</h2>
          <div className="form-grid">
            <FormField
              label="Date"
              type="date"
              value={dateKey}
              onChange={(event) => setDateKey(event.target.value)}
            />
            <SelectField
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TrainingSessionStatus | '')}
            >
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
        </div>
        {loading ? <LoadingState label="Loading sessions" /> : null}
        {!loading && error ? <ErrorState message={error} /> : null}
        {!loading && !error && items.length === 0 ? (
          <p className="empty-state">No sessions found.</p>
        ) : null}
        {items.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Member</th>
                  <th scope="col">Trainer</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((session) => (
                  <tr key={session.id}>
                    <td>
                      <strong>{formatSessionTime(session)}</strong>
                      <span className="cell-muted">{session.durationMinutes} minutes</span>
                    </td>
                    <td>{session.member.fullName ?? session.member.id}</td>
                    <td>{session.trainer.fullName ?? 'Unnamed trainer'}</td>
                    <td>{session.branch?.name ?? '—'}</td>
                    <td>
                      <Badge tone={session.status === 'confirmed' ? 'brand' : 'neutral'}>
                        {STATUS_LABELS[session.status]}
                      </Badge>
                    </td>
                    <td>
                      <div className="row-actions">
                        {session.status === 'requested' ? (
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void handleStatus(session, 'confirmed')}
                          >
                            Confirm
                          </button>
                        ) : null}
                        {session.status === 'confirmed' ? (
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void handleStatus(session, 'completed')}
                          >
                            Complete
                          </button>
                        ) : null}
                        {session.status === 'requested' || session.status === 'confirmed' ? (
                          <>
                            <button
                              type="button"
                              className="button button--ghost button--small"
                              onClick={() => void handleReschedule(session)}
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              className="button button--ghost button--small"
                              onClick={() => void handleStatus(session, 'cancelled')}
                            >
                              Cancel
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="pagination-bar">
          <button
            type="button"
            className="button button--ghost button--small"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </button>
          <span>
            Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
          </span>
          <button
            type="button"
            className="button button--ghost button--small"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </button>
        </div>
      </Panel>
    </>
  );
}
