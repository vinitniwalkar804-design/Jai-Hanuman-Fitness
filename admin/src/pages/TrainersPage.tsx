import { useEffect, useState, type FormEvent } from 'react';
import { CheckboxField, FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import type { Branch, Pagination, Trainer, TrainerInput } from '../lib/catalog';
import { catalogApi } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface TrainerForm {
  userId: string;
  bio: string;
  specializations: string;
  experienceYears: string;
  photoUrl: string;
  branchIds: string[];
}

const emptyForm: TrainerForm = {
  userId: '',
  bio: '',
  specializations: '',
  experienceYears: '',
  photoUrl: '',
  branchIds: [],
};

function toForm(trainer: Trainer): TrainerForm {
  return {
    userId: trainer.user?.id ?? '',
    bio: trainer.bio ?? '',
    specializations: trainer.specializations.join(', '),
    experienceYears: trainer.experienceYears?.toString() ?? '',
    photoUrl: trainer.photoUrl ?? '',
    branchIds: trainer.branches.map((branch) => branch.id),
  };
}

function parseList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function toInput(form: TrainerForm): Omit<TrainerInput, 'userId'> {
  return {
    branches: form.branchIds,
    ...(form.bio.trim() ? { bio: form.bio.trim() } : {}),
    specializations: parseList(form.specializations),
    ...(form.experienceYears.trim() ? { experienceYears: Number(form.experienceYears) } : {}),
    ...(form.photoUrl.trim() ? { photoUrl: form.photoUrl.trim() } : {}),
  };
}

export default function TrainersPage() {
  useDocumentTitle('Trainers');

  const [items, setItems] = useState<Trainer[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Trainer | null>(null);
  const [form, setForm] = useState<TrainerForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeBranches = branches.filter((branch) => branch.isActive);

  useEffect(() => {
    let active = true;
    catalogApi
      .listBranches({ page: 1, limit: 100 })
      .then((result) => {
        if (active) setBranches(result.items);
      })
      .catch(() => {
        if (active) setBranches([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const result = await catalogApi.listTrainers({
          page,
          limit: 20,
          search: search || undefined,
          isActive: statusFilter === 'all' ? undefined : statusFilter === 'active' ? true : false,
        });
        if (!active) return;
        setItems(result.items);
        setPagination(result.pagination);
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [page, search, statusFilter, reloadKey]);

  function update<K extends keyof TrainerForm>(key: K, value: TrainerForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleBranch(branchId: string, checked: boolean) {
    setForm((current) => ({
      ...current,
      branchIds: checked
        ? [...current.branchIds, branchId]
        : current.branchIds.filter((id) => id !== branchId),
    }));
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setActionError(null);
    setFormOpen(true);
  }

  function openEdit(trainer: Trainer) {
    setEditing(trainer);
    setForm(toForm(trainer));
    setActionError(null);
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);

    try {
      if (editing) {
        await catalogApi.updateTrainer(editing.id, {
          ...toInput(form),
          bio: form.bio.trim(),
          experienceYears: form.experienceYears.trim() ? Number(form.experienceYears) : null,
          photoUrl: form.photoUrl.trim() || null,
        });
      } else {
        await catalogApi.createTrainer({ ...toInput(form), userId: form.userId.trim() });
      }
      setFormOpen(false);
      setEditing(null);
      setPage(1);
      setReloadKey((value) => value + 1);
    } catch (submitError) {
      setActionError(getErrorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(trainer: Trainer) {
    const name = trainer.user?.fullName ?? 'this trainer';
    if (
      trainer.isActive &&
      !window.confirm(`Deactivate ${name}? Their user account will remain unchanged.`)
    ) {
      return;
    }

    setActionError(null);
    try {
      await catalogApi.setTrainerStatus(trainer.id, !trainer.isActive);
      setFormOpen(false);
      setEditing(null);
      setReloadKey((value) => value + 1);
    } catch (statusError) {
      setActionError(getErrorMessage(statusError));
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Programme"
        title="Trainers"
        lede="Link existing, email-verified accounts to professional trainer profiles and assign operating branches."
        actions={
          <button type="button" className="button button--primary" onClick={openCreate}>
            Add trainer profile
          </button>
        }
      />

      <p className="alert alert--info">
        Trainer sign-in accounts are not created on this screen. Register and verify the user first;
        a verified member without a member profile can be promoted to trainer when the profile is
        created.
      </p>

      {formOpen ? (
        <Panel className="catalog-form">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">{editing ? 'Edit trainer' : 'New trainer profile'}</p>
              <h2>{editing?.user?.fullName ?? 'Link an existing account'}</h2>
            </div>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => setFormOpen(false)}
            >
              Close
            </button>
          </div>

          {editing?.user ? (
            <div className="detail-note">
              <strong>{editing.user.email}</strong>
              <span>
                Role: {editing.user.role} · Joined {formatDate(editing.createdAt)}
              </span>
            </div>
          ) : null}

          <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
            {!editing ? (
              <FormField
                label="Existing user ID"
                value={form.userId}
                onChange={(event) => update('userId', event.target.value)}
                hint="Find the account ID in the member record. The account must be active and email-verified."
                required
                pattern="[a-fA-F0-9]{24}"
                maxLength={24}
              />
            ) : null}
            <FormField
              label="Experience (years)"
              type="number"
              min={0}
              max={80}
              step={1}
              value={form.experienceYears}
              onChange={(event) => update('experienceYears', event.target.value)}
            />
            <FormField
              label="Specializations"
              value={form.specializations}
              onChange={(event) => update('specializations', event.target.value)}
              hint="Comma-separated, for example: Strength, Mobility."
            />
            <FormField
              label="Photo URL"
              type="url"
              value={form.photoUrl}
              onChange={(event) => update('photoUrl', event.target.value)}
              hint="Optional https image URL."
            />
            <TextAreaField
              label="Profile bio"
              rows={4}
              maxLength={2000}
              value={form.bio}
              onChange={(event) => update('bio', event.target.value)}
            />
            <fieldset className="checkbox-group form-field--wide">
              <legend>Assigned branches</legend>
              {activeBranches.length === 0 ? (
                <p className="form-hint">
                  No active branches are available. The profile can be saved without an assignment.
                </p>
              ) : (
                <div className="checkbox-grid">
                  {activeBranches.map((branch) => (
                    <CheckboxField
                      key={branch.id}
                      label={`${branch.name} · ${branch.city}`}
                      checked={form.branchIds.includes(branch.id)}
                      onChange={(event) => toggleBranch(branch.id, event.target.checked)}
                    />
                  ))}
                </div>
              )}
              <p className="form-hint">Inactive branches cannot be assigned.</p>
            </fieldset>
            {actionError ? (
              <p className="alert alert--error form-field--wide" role="alert">
                {actionError}
              </p>
            ) : null}
            <div className="form-actions form-field--wide">
              <button type="submit" className="button button--primary" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Create profile'}
              </button>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        </Panel>
      ) : null}

      {actionError && !formOpen ? (
        <p className="alert alert--error" role="alert">
          {actionError}
        </p>
      ) : null}

      <Panel className="catalog-list">
        <div className="catalog-toolbar">
          <form
            className="catalog-search"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setSearch(searchInput.trim());
            }}
          >
            <label className="sr-only" htmlFor="trainer-search">
              Search trainers
            </label>
            <input
              id="trainer-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name, email, bio or specialization"
            />
            <button type="submit" className="button button--ghost button--small">
              Search
            </button>
          </form>
          <SelectField
            label="Status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>
        </div>

        {loading ? <LoadingState label="Loading trainers" /> : null}
        {!loading && error ? (
          <ErrorState message={error} onAction={() => setReloadKey((value) => value + 1)} />
        ) : null}
        {!loading && !error && items.length === 0 ? (
          <div className="empty-state">
            <h2>{search ? 'No trainers match this search' : 'No trainer profiles yet'}</h2>
            <p>Link a verified account to publish the first trainer profile.</p>
          </div>
        ) : null}
        {!loading && !error && items.length > 0 ? (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Trainer</th>
                    <th scope="col">Branches</th>
                    <th scope="col">Profile</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((trainer) => (
                    <tr key={trainer.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{trainer.user?.fullName ?? 'Missing user'}</strong>
                          <span className="cell-muted">
                            {trainer.user?.email ?? 'No linked account'}
                          </span>
                          <span className="cell-muted">
                            {trainer.user?.isEmailVerified ? 'Email verified' : 'Email unverified'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          {trainer.branches.length > 0 ? (
                            trainer.branches.map((branch) => (
                              <span key={branch.id}>
                                {branch.name}
                                {branch.isActive ? '' : ' (inactive)'}
                              </span>
                            ))
                          ) : (
                            <span className="cell-muted">Unassigned</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span>
                            {trainer.experienceYears !== null
                              ? `${trainer.experienceYears} years`
                              : 'Experience not set'}
                          </span>
                          <span className="cell-muted">
                            {trainer.specializations.length > 0
                              ? trainer.specializations.join(', ')
                              : 'No specializations'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={trainer.isActive ? 'brand' : 'neutral'}>
                          {trainer.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => openEdit(trainer)}
                          >
                            View / edit
                          </button>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void toggleStatus(trainer)}
                          >
                            {trainer.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <p>
                {pagination.total} {pagination.total === 1 ? 'trainer' : 'trainers'} · page{' '}
                {pagination.page} of {Math.max(1, pagination.totalPages)}
              </p>
              <div className="row-actions">
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  disabled={page <= 1}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() => setPage((value) => value + 1)}
                  disabled={page >= pagination.totalPages}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </Panel>
    </>
  );
}
