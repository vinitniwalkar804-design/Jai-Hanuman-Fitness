import { useEffect, useState, type FormEvent } from 'react';
import { FormField, SelectField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { catalogApi } from '../lib/catalog';
import type { BranchOption } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import {
  getAvailableSlots,
  getTrainerAvailability,
  listTrainingTrainers,
  saveTrainerAvailability,
  type Availability,
  type AvailableSlot,
  type TimeSlot,
  type TrainerCard,
  type WeekDay,
} from '../lib/training';

const WEEK_DAYS: WeekDay[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

interface WeeklyRow {
  day: WeekDay;
  startTime: string;
  endTime: string;
  breakStart: string;
  breakEnd: string;
}

interface ExceptionRow {
  dateKey: string;
  type: 'unavailable' | 'custom';
  reason: string;
  slots: string;
}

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

function timeSlotText(slot: TimeSlot): string {
  return `${slot.startTime}-${slot.endTime}`;
}

function parseSlotText(value: string): TimeSlot[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [startTime, endTime] = entry.split('-').map((part) => part.trim());
      return { startTime, endTime, breakStart: null, breakEnd: null };
    });
}

function emptyWeeklyRow(): WeeklyRow {
  return { day: 'monday', startTime: '09:00', endTime: '18:00', breakStart: '', breakEnd: '' };
}

export default function TrainerAvailabilityPage() {
  useDocumentTitle('Trainer availability');

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [trainers, setTrainers] = useState<TrainerCard[]>([]);
  const [trainerId, setTrainerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [dateKey, setDateKey] = useState(istTodayKey());
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [slotMinutes, setSlotMinutes] = useState(60);
  const [bufferMinutes, setBufferMinutes] = useState(0);
  const [weeklyRows, setWeeklyRows] = useState<WeeklyRow[]>([]);
  const [exceptionRows, setExceptionRows] = useState<ExceptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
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
        setTrainers(trainerResult.items);
        setTrainerId((current) => current || trainerResult.items[0]?.id || '');
      })
      .catch((loadError) => {
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load trainer options.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!trainerId) {
      return;
    }

    let cancelled = false;
    getTrainerAvailability(trainerId)
      .then((result) => {
        if (cancelled) return;
        setError(null);
        setAvailability(result);
        setSlotMinutes(result?.slotMinutes ?? 60);
        setBufferMinutes(result?.bufferMinutes ?? 0);
        setWeeklyRows(
          result?.weeklySlots.map((slot) => ({
            day: slot.day,
            startTime: slot.startTime,
            endTime: slot.endTime,
            breakStart: slot.breakStart ?? '',
            breakEnd: slot.breakEnd ?? '',
          })) ?? [emptyWeeklyRow()],
        );
        setExceptionRows(
          result?.exceptions.map((exception) => ({
            dateKey: exception.dateKey,
            type: exception.type,
            reason: exception.reason ?? '',
            slots: exception.slots.map(timeSlotText).join(', '),
          })) ?? [],
        );
      })
      .catch((loadError) => {
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load availability.'));
      });
    return () => {
      cancelled = true;
    };
  }, [trainerId, reloadKey]);

  useEffect(() => {
    if (!trainerId || !dateKey) {
      return;
    }
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        setSlotsLoading(true);
        return getAvailableSlots(trainerId, { dateKey, durationMinutes });
      })
      .then((result) => {
        if (!cancelled) setSlots(result);
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trainerId, dateKey, durationMinutes, reloadKey, availability]);

  function selectTrainer(id: string) {
    setTrainerId(id);
    setAvailability(null);
    setSlotMinutes(60);
    setBufferMinutes(0);
    setWeeklyRows([emptyWeeklyRow()]);
    setExceptionRows([]);
    setSlots([]);
  }

  function selectDate(value: string) {
    setDateKey(value);
    setSlots([]);
  }

  function selectDuration(value: number) {
    setDurationMinutes(value);
    setSlots([]);
  }

  function updateWeekly(index: number, patch: Partial<WeeklyRow>) {
    setWeeklyRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  function updateException(index: number, patch: Partial<ExceptionRow>) {
    setExceptionRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trainerId) return;

    setSaving(true);
    setActionError(null);
    setSuccess(null);

    try {
      const saved = await saveTrainerAvailability(trainerId, {
        slotMinutes: Number(slotMinutes),
        bufferMinutes: Number(bufferMinutes),
        weeklySlots: weeklyRows.map((row) => ({
          day: row.day,
          startTime: row.startTime,
          endTime: row.endTime,
          breakStart: row.breakStart || null,
          breakEnd: row.breakEnd || null,
        })),
        exceptions: exceptionRows
          .filter((row) => row.dateKey)
          .map((row) => ({
            dateKey: row.dateKey,
            type: row.type,
            reason: row.reason || null,
            slots: row.type === 'custom' ? parseSlotText(row.slots) : [],
          })),
      });
      setAvailability(saved);
      setReloadKey((value) => value + 1);
      setSuccess('Availability saved.');
    } catch (saveError) {
      setActionError(getErrorMessage(saveError, 'Failed to save availability.'));
    } finally {
      setSaving(false);
    }
  }

  const visibleSlots = trainerId && dateKey ? slots : [];
  const slotsBusy = Boolean(trainerId && dateKey) && slotsLoading;

  if (loading) {
    return <LoadingState label="Loading trainer availability" />;
  }
  if (error) {
    return <ErrorState message={error} />;
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Trainer availability"
        lede="Define recurring working hours, dated exceptions, and booking slot lengths for each trainer."
      />

      <Panel>
        <div className="form-grid">
          <SelectField
            label="Trainer"
            value={trainerId}
            onChange={(event) => selectTrainer(event.target.value)}
          >
            <option value="">Select a trainer</option>
            {trainers
              .filter(
                (trainer) =>
                  !branchId ||
                  trainer.branches.some((trainerBranch) => trainerBranch.id === branchId),
              )
              .map((trainer) => (
                <option key={trainer.id} value={trainer.id}>
                  {trainer.user?.fullName ?? 'Unnamed trainer'}
                </option>
              ))}
          </SelectField>
          <SelectField
            label="Branch filter"
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            <option value="">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
        </div>
      </Panel>

      {trainerId ? (
        <>
          {actionError ? <p className="alert alert--error">{actionError}</p> : null}
          {success ? <p className="alert alert--success">{success}</p> : null}

          <form className="catalog-form" onSubmit={(event) => void handleSave(event)}>
            <Panel>
              <div className="catalog-form__heading">
                <h2>Weekly hours</h2>
                <Badge tone={availability ? 'brand' : 'neutral'}>
                  {availability ? 'Saved schedule' : 'No schedule yet'}
                </Badge>
              </div>
              <div className="form-grid">
                <FormField
                  label="Slot length (minutes)"
                  type="number"
                  min={15}
                  max={180}
                  step={15}
                  value={slotMinutes}
                  onChange={(event) => setSlotMinutes(Number(event.target.value))}
                  required
                />
                <FormField
                  label="Buffer between slots (minutes)"
                  type="number"
                  min={0}
                  max={60}
                  value={bufferMinutes}
                  onChange={(event) => setBufferMinutes(Number(event.target.value))}
                  required
                />
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col">Start</th>
                      <th scope="col">End</th>
                      <th scope="col">Break start</th>
                      <th scope="col">Break end</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {weeklyRows.map((row, index) => (
                      <tr key={`${row.day}-${index}`}>
                        <td>
                          <select
                            value={row.day}
                            onChange={(event) =>
                              updateWeekly(index, { day: event.target.value as WeekDay })
                            }
                          >
                            {WEEK_DAYS.map((day) => (
                              <option key={day} value={day}>
                                {day}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="time"
                            value={row.startTime}
                            onChange={(event) =>
                              updateWeekly(index, { startTime: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            value={row.endTime}
                            onChange={(event) =>
                              updateWeekly(index, { endTime: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            value={row.breakStart}
                            onChange={(event) =>
                              updateWeekly(index, { breakStart: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            value={row.breakEnd}
                            onChange={(event) =>
                              updateWeekly(index, { breakEnd: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() =>
                              setWeeklyRows((current) =>
                                current.filter((_, rowIndex) => rowIndex !== index),
                              )
                            }
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={() => setWeeklyRows((current) => [...current, emptyWeeklyRow()])}
              >
                Add day
              </button>
            </Panel>

            <Panel>
              <div className="catalog-form__heading">
                <h2>Dated exceptions</h2>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Type</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Custom slots</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {exceptionRows.map((row, index) => (
                      <tr key={`${row.dateKey}-${index}`}>
                        <td>
                          <input
                            type="date"
                            value={row.dateKey}
                            onChange={(event) =>
                              updateException(index, { dateKey: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <select
                            value={row.type}
                            onChange={(event) =>
                              updateException(index, {
                                type: event.target.value as ExceptionRow['type'],
                              })
                            }
                          >
                            <option value="unavailable">Unavailable</option>
                            <option value="custom">Custom slots</option>
                          </select>
                        </td>
                        <td>
                          <input
                            value={row.reason}
                            onChange={(event) =>
                              updateException(index, { reason: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            value={row.slots}
                            disabled={row.type !== 'custom'}
                            placeholder="09:00-12:00, 14:00-17:00"
                            onChange={(event) =>
                              updateException(index, { slots: event.target.value })
                            }
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() =>
                              setExceptionRows((current) =>
                                current.filter((_, rowIndex) => rowIndex !== index),
                              )
                            }
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={() =>
                  setExceptionRows((current) => [
                    ...current,
                    { dateKey: '', type: 'unavailable', reason: '', slots: '' },
                  ])
                }
              >
                Add exception
              </button>
            </Panel>

            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save availability'}
              </button>
            </div>
          </form>

          <Panel>
            <div className="catalog-form__heading">
              <h2>Available slots preview</h2>
            </div>
            <div className="form-grid">
              <FormField
                label="Date"
                type="date"
                value={dateKey}
                onChange={(event) => selectDate(event.target.value)}
              />
              <FormField
                label="Duration (minutes)"
                type="number"
                min={15}
                max={180}
                step={15}
                value={durationMinutes}
                onChange={(event) => selectDuration(Number(event.target.value))}
              />
            </div>
            {slotsBusy ? <LoadingState label="Loading slots" /> : null}
            {!slotsBusy && visibleSlots.length === 0 ? (
              <p className="empty-state">No open slots for this date.</p>
            ) : null}
            <div className="chip-list">
              {visibleSlots.map((slot) => (
                <Badge key={slot.startMinute} tone="brand">
                  {slot.startTime}–{slot.endTime}
                </Badge>
              ))}
            </div>
          </Panel>
        </>
      ) : null}
    </>
  );
}
