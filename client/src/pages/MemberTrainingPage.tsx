import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import {
  cancelTrainingSession,
  createTrainingSession,
  getAvailableSlots,
  getMyTrainerAssignment,
  listPublicTrainers,
  listTrainingSessions,
  parseRescheduleInput,
  rescheduleTrainingSession,
  type AvailableSlot,
  type TrainerAssignment,
  type TrainerCard,
  type TrainingSession,
} from '../lib/training';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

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

function formatSlotTime(startMinute: number, endMinute: number): string {
  const format = (minute: number) =>
    `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return `${format(startMinute)}–${format(endMinute)}`;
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

function sessionTone(status: TrainingSession['status']) {
  if (status === 'confirmed') return 'success' as const;
  if (status === 'cancelled' || status === 'missed') return 'warning' as const;
  return 'neutral' as const;
}

export default function MemberTrainingPage() {
  useDocumentTitle('Personal training');

  const [trainers, setTrainers] = useState<TrainerCard[]>([]);
  const [assignment, setAssignment] = useState<TrainerAssignment | null>(null);
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [trainerId, setTrainerId] = useState('');
  const [dateKey, setDateKey] = useState(istTodayKey());
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [loading, setLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loadSessions = useCallback(async () => {
    const result = await listTrainingSessions({ limit: 20 });
    setSessions(result.items);
  }, []);

  useEffect(() => {
    let active = true;

    void Promise.resolve()
      .then(() =>
        Promise.all([
          listPublicTrainers({ limit: 100 }),
          getMyTrainerAssignment(),
          listTrainingSessions({ limit: 20 }),
        ]),
      )
      .then(([trainerResult, assignmentResult, sessionResult]) => {
        if (!active) return;
        setTrainers(trainerResult.items);
        setAssignment(assignmentResult);
        setSessions(sessionResult.items);
        if (assignmentResult) {
          setTrainerId(assignmentResult.trainer.id);
        } else {
          setTrainerId(trainerResult.items[0]?.id ?? '');
        }
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught, 'Your training details could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!trainerId || !dateKey) {
      return;
    }

    let active = true;
    void Promise.resolve()
      .then(() => {
        setSlotsLoading(true);
        return getAvailableSlots(trainerId, dateKey, durationMinutes);
      })
      .then((result) => {
        if (active) setSlots(result);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught, 'Available slots could not be loaded.'));
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [trainerId, dateKey, durationMinutes]);

  const assignedTrainerId = assignment?.trainer.id ?? null;
  const availableSlots = trainerId && dateKey ? slots : [];
  const slotsBusy = Boolean(trainerId && dateKey) && slotsLoading;
  const branchId =
    assignment?.branch?.id ??
    trainers
      .find((trainer) => trainer.id === trainerId)
      ?.branches.find((branch) => branch.isActive !== false)?.id ??
    '';

  function selectTrainer(id: string) {
    setTrainerId(id);
    setSelectedSlot(null);
  }

  function selectDate(value: string) {
    setDateKey(value);
    setSelectedSlot(null);
  }

  function selectDuration(value: number) {
    setDurationMinutes(value);
    setSelectedSlot(null);
  }

  async function handleBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot || !trainerId || !branchId) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createTrainingSession({
        trainerId,
        branchId,
        dateKey,
        startMinute: selectedSlot.startMinute,
        durationMinutes,
      });
      setNotice('Your session request was sent. The gym will confirm it shortly.');
      setSelectedSlot(null);
      await loadSessions();
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught, 'Your session request could not be sent.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(session: TrainingSession) {
    setError(null);
    setNotice(null);
    try {
      await cancelTrainingSession(session.id, 'Cancelled by member');
      setNotice('Your session was cancelled.');
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught, 'Your session could not be cancelled.'));
    }
  }

  async function handleReschedule(session: TrainingSession) {
    const nextDate = window.prompt('New date (YYYY-MM-DD):', session.dateKey);
    if (!nextDate) return;
    const nextTime = window.prompt(
      'New start time (HH:mm):',
      `${String(Math.floor(session.startMinute / 60)).padStart(2, '0')}:${String(session.startMinute % 60).padStart(2, '0')}`,
    );
    if (!nextTime) return;
    const parsed = parseRescheduleInput(nextDate, nextTime);
    if (!parsed) {
      setError('Enter a valid date (YYYY-MM-DD) and time (HH:mm).');
      return;
    }

    setError(null);
    setNotice(null);
    try {
      await rescheduleTrainingSession(session.id, parsed);
      setNotice('Your reschedule request was sent.');
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught, 'Your session could not be rescheduled.'));
    }
  }

  if (loading) {
    return <LoadingState label="Loading personal training" />;
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Personal training"
        lede="Review your assigned trainer, request a session, and manage upcoming training appointments."
      />

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="form-notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="account-grid">
        <Card className="account-profile">
          <h2>Your trainer</h2>
          {!assignment ? (
            <p>
              You do not have an active trainer assignment yet. Contact the front desk to be
              assigned before requesting sessions.
            </p>
          ) : (
            <>
              <p>
                <strong>{assignment.trainer.user?.fullName ?? 'Assigned trainer'}</strong>
              </p>
              <dl className="account-facts">
                <div>
                  <dt>Branch</dt>
                  <dd>{assignment.branch?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Assigned</dt>
                  <dd>{new Date(assignment.startedAt).toLocaleDateString()}</dd>
                </div>
              </dl>
            </>
          )}

          <h2 style={{ marginTop: 'var(--space-6)' }}>Trainer directory</h2>
          <div className="card-grid">
            {trainers.map((trainer) => (
              <button
                key={trainer.id}
                type="button"
                className="button button--ghost"
                onClick={() => selectTrainer(trainer.id)}
                disabled={Boolean(assignedTrainerId && assignedTrainerId !== trainer.id)}
              >
                {trainer.user?.fullName ?? 'Unnamed trainer'}
              </button>
            ))}
          </div>
        </Card>

        <Card className="account-sessions">
          <h2>Request a session</h2>
          <form className="auth-form" onSubmit={(event) => void handleBook(event)}>
            <div className="form-field">
              <label htmlFor="training-date">Date</label>
              <input
                id="training-date"
                type="date"
                value={dateKey}
                onChange={(event) => selectDate(event.target.value)}
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="training-duration">Duration</label>
              <select
                id="training-duration"
                value={durationMinutes}
                onChange={(event) => selectDuration(Number(event.target.value))}
              >
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
                <option value={90}>90 minutes</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="training-slot">Available slot</label>
              <select
                id="training-slot"
                value={selectedSlot ? `${selectedSlot.startMinute}-${selectedSlot.endMinute}` : ''}
                onChange={(event) => {
                  const [startMinute, endMinute] = event.target.value.split('-').map(Number);
                  setSelectedSlot(
                    availableSlots.find(
                      (slot) => slot.startMinute === startMinute && slot.endMinute === endMinute,
                    ) ?? null,
                  );
                }}
                required
              >
                <option value="">Select a slot</option>
                {availableSlots.map((slot) => (
                  <option key={slot.startMinute} value={`${slot.startMinute}-${slot.endMinute}`}>
                    {formatSlotTime(slot.startMinute, slot.endMinute)}
                  </option>
                ))}
              </select>
              {slotsBusy ? <span className="form-field__hint">Loading slots…</span> : null}
              {!slotsBusy && availableSlots.length === 0 ? (
                <span className="form-field__hint">No slots are available for this date.</span>
              ) : null}
            </div>
            <button
              type="submit"
              className="button button--primary"
              disabled={!assignment || !selectedSlot || saving || !branchId}
            >
              {saving ? 'Requesting…' : 'Request session'}
            </button>
          </form>
        </Card>
      </div>

      <Card className="account-sessions">
        <h2>Your sessions</h2>
        {sessions.length === 0 ? <p>You have no training sessions yet.</p> : null}
        {sessions.map((session) => (
          <div key={session.id} className="attendance-today">
            <div className="attendance-card__head">
              <div>
                <strong>{formatSessionTime(session)}</strong>
                <p>
                  {session.trainer.fullName ?? 'Trainer'} · {session.durationMinutes} minutes
                </p>
              </div>
              <Badge tone={sessionTone(session.status)}>{session.status}</Badge>
            </div>
            {session.status === 'requested' || session.status === 'confirmed' ? (
              <div className="button-row">
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => void handleReschedule(session)}
                >
                  Reschedule
                </button>
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => void handleCancel(session)}
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </Card>
    </>
  );
}
