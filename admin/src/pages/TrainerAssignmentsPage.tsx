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
import { formatDate } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import {
  createTrainerAssignment,
  endTrainerAssignment,
  listTrainerAssignments,
  listTrainingTrainers,
  type TrainerAssignment,
  type TrainerCard,
} from '../lib/training';

export default function TrainerAssignmentsPage() {
  useDocumentTitle('Trainer assignments');

  const [trainers, setTrainers] = useState<TrainerCard[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [items, setItems] = useState<TrainerAssignment[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [memberId, setMemberId] = useState('');
  const [trainerId, setTrainerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<'active' | 'ended' | ''>('active');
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
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load assignment options.'));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    listTrainerAssignments({ page, limit: 20, status: status || undefined })
      .then((result) => {
        if (cancelled) return;
        setError(null);
        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((loadError) => {
        if (!cancelled) setError(getErrorMessage(loadError, 'Failed to load assignments.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, status, reloadKey]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    try {
      await createTrainerAssignment({
        memberId: memberId.trim(),
        trainerId,
        branchId,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setMemberId('');
      setNotes('');
      setPage(1);
      setReloadKey((value) => value + 1);
    } catch (createError) {
      setActionError(getErrorMessage(createError, 'Failed to create assignment.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleEnd(assignment: TrainerAssignment) {
    const reason = window.prompt('Reason for ending this assignment (optional):') ?? undefined;
    setActionError(null);
    try {
      await endTrainerAssignment(assignment.id, reason || undefined);
      setReloadKey((value) => value + 1);
    } catch (endError) {
      setActionError(getErrorMessage(endError, 'Failed to end assignment.'));
    }
  }

  if (loading && items.length === 0) {
    return <LoadingState label="Loading trainer assignments" />;
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Trainer assignments"
        lede="Link active members to an assigned trainer and keep a complete assignment history."
      />

      {actionError ? <p className="alert alert--error">{actionError}</p> : null}

      <Panel>
        <div className="catalog-form__heading">
          <h2>New assignment</h2>
        </div>
        <form className="form-grid" onSubmit={(event) => void handleCreate(event)}>
          <FormField
            label="Member ID"
            value={memberId}
            onChange={(event) => setMemberId(event.target.value)}
            placeholder="Member profile ID"
            pattern="[a-fA-F0-9]{24}"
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
          <TextAreaField
            label="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
          />
          <div className="form-actions">
            <button type="submit" className="button button--primary" disabled={saving}>
              {saving ? 'Assigning…' : 'Assign trainer'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel>
        <div className="catalog-form__heading">
          <h2>Assignment history</h2>
          <SelectField
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as 'active' | 'ended' | '');
              setPage(1);
            }}
          >
            <option value="active">Active</option>
            <option value="ended">Ended</option>
            <option value="">All</option>
          </SelectField>
        </div>
        {error ? <ErrorState message={error} /> : null}
        {!error && items.length === 0 ? <p className="empty-state">No assignments found.</p> : null}
        {items.length > 0 ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Trainer</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Status</th>
                  <th scope="col">Started</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((assignment) => (
                  <tr key={assignment.id}>
                    <td>
                      <strong>
                        {assignment.member.fullName ??
                          assignment.member.memberCode ??
                          assignment.member.id}
                      </strong>
                      <span className="cell-muted">
                        {assignment.member.email ?? assignment.member.id}
                      </span>
                    </td>
                    <td>{assignment.trainer.user?.fullName ?? 'Unnamed trainer'}</td>
                    <td>{assignment.branch?.name ?? '—'}</td>
                    <td>
                      <Badge tone={assignment.status === 'active' ? 'brand' : 'neutral'}>
                        {assignment.status}
                      </Badge>
                    </td>
                    <td>{formatDate(assignment.startedAt)}</td>
                    <td>
                      {assignment.status === 'active' ? (
                        <button
                          type="button"
                          className="button button--ghost button--small"
                          onClick={() => void handleEnd(assignment)}
                        >
                          End
                        </button>
                      ) : null}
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
