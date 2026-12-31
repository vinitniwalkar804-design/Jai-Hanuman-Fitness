import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { useChat } from '../lib/ChatContext';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import {
  getTrainerSchedule,
  listTrainerAssignments,
  parseRescheduleInput,
  rescheduleTrainingSession,
  updateTrainingSessionStatus,
  type TrainerAssignment,
  type TrainingSession,
  type TrainingSessionStatus,
} from '../lib/training';

function formatSessionTime(session: TrainingSession): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(session.startsAt));
}

function sessionTone(status: TrainingSessionStatus) {
  if (status === 'confirmed') return 'success' as const;
  if (status === 'requested') return 'brand' as const;
  if (status === 'cancelled' || status === 'missed') return 'warning' as const;
  return 'neutral' as const;
}

export default function TrainerDashboardPage() {
  useDocumentTitle('Trainer dashboard');
  const navigate = useNavigate();
  const { createConversation } = useChat();

  const [assignments, setAssignments] = useState<TrainerAssignment[]>([]);
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [assignmentResult, scheduleResult] = await Promise.all([
      listTrainerAssignments(),
      getTrainerSchedule(),
    ]);
    setAssignments(assignmentResult.filter((assignment) => assignment.status === 'active'));
    setSessions(scheduleResult.items);
  }, []);

  useEffect(() => {
    let active = true;

    void Promise.resolve()
      .then(load)
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught, 'Your dashboard could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [load]);

  async function handleStatus(session: TrainingSession, status: TrainingSessionStatus) {
    if (
      status !== 'confirmed' &&
      status !== 'completed' &&
      status !== 'cancelled' &&
      status !== 'missed'
    ) {
      return;
    }

    setError(null);
    setNotice(null);
    const reason =
      status === 'cancelled' || status === 'missed'
        ? (window.prompt('Reason (optional):') ?? undefined)
        : undefined;

    try {
      await updateTrainingSessionStatus(session.id, {
        status,
        ...(reason ? { reason } : {}),
      });
      setNotice(`Session marked ${status}.`);
      await load();
    } catch (caught) {
      setError(getErrorMessage(caught, 'The session could not be updated.'));
    }
  }

  async function handleReschedule(session: TrainingSession) {
    const dateKey = window.prompt('New date (YYYY-MM-DD):', session.dateKey);
    if (!dateKey) return;
    const startTime = window.prompt(
      'New start time (HH:mm):',
      `${String(Math.floor(session.startMinute / 60)).padStart(2, '0')}:${String(session.startMinute % 60).padStart(2, '0')}`,
    );
    if (!startTime) return;
    const parsed = parseRescheduleInput(dateKey, startTime);
    if (!parsed) {
      setError('Enter a valid date (YYYY-MM-DD) and time (HH:mm).');
      return;
    }

    setError(null);
    setNotice(null);
    try {
      await rescheduleTrainingSession(session.id, parsed);
      setNotice('Session rescheduled.');
      await load();
    } catch (caught) {
      setError(getErrorMessage(caught, 'The session could not be rescheduled.'));
    }
  }

  async function handleMessage(assignment: TrainerAssignment) {
    setError(null);
    setNotice(null);
    try {
      const conversation = await createConversation({ memberId: assignment.member.id });
      navigate(`/messages/${conversation.id}`);
    } catch (caught) {
      setError(getErrorMessage(caught, 'A conversation could not be opened for this member.'));
    }
  }

  if (loading) {
    return <LoadingState label="Loading trainer dashboard" />;
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Trainer dashboard"
        lede="Review your assigned members and manage personal-training session requests."
      />

      {error ? <ErrorState message={error} /> : null}
      {notice ? (
        <p className="form-notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="account-grid">
        <Card className="account-profile">
          <h2>Assigned members</h2>
          {assignments.length === 0 ? <p>No active member assignments.</p> : null}
          <div className="card-grid">
            {assignments.map((assignment) => (
              <div key={assignment.id}>
                <strong>
                  {assignment.member.fullName ?? assignment.member.memberCode ?? 'Member'}
                </strong>
                <p>{assignment.branch?.name ?? '—'}</p>
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => void handleMessage(assignment)}
                >
                  Message
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card className="account-sessions">
          <h2>Schedule</h2>
          {sessions.length === 0 ? <p>No sessions are scheduled.</p> : null}
          {sessions.map((session) => (
            <div key={session.id} className="attendance-today">
              <div className="attendance-card__head">
                <div>
                  <strong>{formatSessionTime(session)}</strong>
                  <p>
                    {session.member.fullName ?? 'Member'} · {session.durationMinutes} minutes
                  </p>
                </div>
                <Badge tone={sessionTone(session.status)}>{session.status}</Badge>
              </div>

              {session.status === 'requested' || session.status === 'confirmed' ? (
                <div className="button-row">
                  {session.status === 'requested' ? (
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => void handleStatus(session, 'confirmed')}
                    >
                      Confirm
                    </button>
                  ) : null}
                  {session.status === 'confirmed' ? (
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => void handleStatus(session, 'completed')}
                    >
                      Complete
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button--ghost"
                    onClick={() => void handleReschedule(session)}
                  >
                    Reschedule
                  </button>
                  {session.status === 'confirmed' ? (
                    <button
                      type="button"
                      className="button button--ghost"
                      onClick={() => void handleStatus(session, 'missed')}
                    >
                      Mark missed
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button--ghost"
                    onClick={() => void handleStatus(session, 'cancelled')}
                  >
                    Cancel
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
