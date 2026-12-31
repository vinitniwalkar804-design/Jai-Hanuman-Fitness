import { useEffect, useState, type FormEvent } from 'react';
import { CheckboxField, FormField, SelectField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import type { Branch, BranchInput, Pagination } from '../lib/catalog';
import { catalogApi } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface BranchForm {
  name: string;
  slug: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  phone: string;
  email: string;
  isActive: boolean;
}

const emptyForm: BranchForm = {
  name: '',
  slug: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  country: 'India',
  phone: '',
  email: '',
  isActive: true,
};

function toForm(branch: Branch): BranchForm {
  return {
    name: branch.name,
    slug: branch.slug,
    addressLine1: branch.addressLine1,
    addressLine2: branch.addressLine2 ?? '',
    city: branch.city,
    state: branch.state,
    pincode: branch.pincode,
    country: branch.country,
    phone: branch.phone ?? '',
    email: branch.email ?? '',
    isActive: branch.isActive,
  };
}

function toInput(form: BranchForm): BranchInput {
  return {
    name: form.name.trim(),
    ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
    addressLine1: form.addressLine1.trim(),
    ...(form.addressLine2.trim() ? { addressLine2: form.addressLine2.trim() } : {}),
    city: form.city.trim(),
    state: form.state.trim(),
    pincode: form.pincode.trim(),
    country: form.country.trim(),
    ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
    ...(form.email.trim() ? { email: form.email.trim() } : {}),
  };
}

export default function BranchesPage() {
  useDocumentTitle('Branches');

  const [items, setItems] = useState<Branch[]>([]);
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
  const [editing, setEditing] = useState<Branch | null>(null);
  const [form, setForm] = useState<BranchForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const result = await catalogApi.listBranches({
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

  function update<K extends keyof BranchForm>(key: K, value: BranchForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setActionError(null);
    setActionSuccess(null);
    setFormOpen(true);
  }

  function openEdit(branch: Branch) {
    setEditing(branch);
    setForm(toForm(branch));
    setActionError(null);
    setActionSuccess(null);
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      if (editing) {
        const input = toInput(form);
        await catalogApi.updateBranch(editing.id, {
          ...input,
          addressLine2: form.addressLine2.trim() || null,
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
        });
        if (form.isActive !== editing.isActive) {
          await catalogApi.setBranchStatus(editing.id, form.isActive);
        }
        setActionSuccess('Branch updated.');
      } else {
        await catalogApi.createBranch(toInput(form));
        setActionSuccess('Branch created.');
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

  async function toggleStatus(branch: Branch) {
    if (
      branch.isActive &&
      !window.confirm(`Deactivate ${branch.name}? It will be hidden from the public website.`)
    ) {
      return;
    }

    setActionError(null);
    setActionSuccess(null);
    try {
      await catalogApi.setBranchStatus(branch.id, !branch.isActive);
      setEditing((current) => (current?.id === branch.id ? null : current));
      setFormOpen(false);
      setActionSuccess(branch.isActive ? 'Branch deactivated.' : 'Branch activated.');
      setReloadKey((value) => value + 1);
    } catch (statusError) {
      setActionError(getErrorMessage(statusError));
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Branches"
        lede="Manage the gym locations shown on the public website. Deactivation is reversible; branch records are never deleted."
        actions={
          <button type="button" className="button button--primary" onClick={openCreate}>
            Add branch
          </button>
        }
      />

      {formOpen ? (
        <Panel className="catalog-form">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">{editing ? 'Edit branch' : 'New branch'}</p>
              <h2>{editing ? editing.name : 'Create a branch'}</h2>
            </div>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => setFormOpen(false)}
            >
              Close
            </button>
          </div>

          {editing?.openingHours.length ? (
            <div className="detail-note">
              <strong>Opening hours</strong>
              <span>
                {editing.openingHours
                  .map((entry) => `${entry.day}: ${entry.openTime}-${entry.closeTime}`)
                  .join(' · ')}
              </span>
            </div>
          ) : null}

          <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
            <FormField
              label="Branch name"
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              required
              minLength={2}
              maxLength={120}
            />
            <FormField
              label="Slug"
              value={form.slug}
              onChange={(event) => update('slug', event.target.value)}
              hint="Leave blank to generate from the name."
              maxLength={80}
            />
            <FormField
              label="Address line 1"
              value={form.addressLine1}
              onChange={(event) => update('addressLine1', event.target.value)}
              required
              minLength={3}
              maxLength={200}
            />
            <FormField
              label="Address line 2"
              value={form.addressLine2}
              onChange={(event) => update('addressLine2', event.target.value)}
              maxLength={200}
            />
            <FormField
              label="City"
              value={form.city}
              onChange={(event) => update('city', event.target.value)}
              required
            />
            <FormField
              label="State"
              value={form.state}
              onChange={(event) => update('state', event.target.value)}
              required
            />
            <FormField
              label="Pincode"
              value={form.pincode}
              onChange={(event) => update('pincode', event.target.value)}
              required
            />
            <FormField
              label="Country"
              value={form.country}
              onChange={(event) => update('country', event.target.value)}
            />
            <FormField
              label="Phone"
              value={form.phone}
              onChange={(event) => update('phone', event.target.value)}
              inputMode="tel"
            />
            <FormField
              label="Email"
              type="email"
              value={form.email}
              onChange={(event) => update('email', event.target.value)}
            />
            {editing ? (
              <div className="form-field form-field--wide">
                <CheckboxField
                  label="Branch is active and visible publicly"
                  checked={form.isActive}
                  onChange={(event) => update('isActive', event.target.checked)}
                />
              </div>
            ) : null}
            {actionError ? (
              <p className="alert alert--error form-field--wide" role="alert">
                {actionError}
              </p>
            ) : null}
            <div className="form-actions form-field--wide">
              <button type="submit" className="button button--primary" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Create branch'}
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

      {actionSuccess && !formOpen ? <p className="alert alert--info">{actionSuccess}</p> : null}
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
            <label className="sr-only" htmlFor="branch-search">
              Search branches
            </label>
            <input
              id="branch-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name, city or address"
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

        {loading ? <LoadingState label="Loading branches" /> : null}
        {!loading && error ? (
          <ErrorState message={error} onAction={() => setReloadKey((value) => value + 1)} />
        ) : null}
        {!loading && !error && items.length === 0 ? (
          <div className="empty-state">
            <h2>{search ? 'No branches match this search' : 'No branches yet'}</h2>
            <p>Create the first branch to publish a location on the website.</p>
          </div>
        ) : null}
        {!loading && !error && items.length > 0 ? (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Branch</th>
                    <th scope="col">Address</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((branch) => (
                    <tr key={branch.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{branch.name}</strong>
                          <span className="cell-muted">/{branch.slug}</span>
                          <span className="cell-muted">Updated {formatDate(branch.updatedAt)}</span>
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span>{branch.addressLine1}</span>
                          {branch.addressLine2 ? <span>{branch.addressLine2}</span> : null}
                          <span className="cell-muted">
                            {branch.city}, {branch.state} {branch.pincode}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span>{branch.phone ?? 'No phone'}</span>
                          <span className="cell-muted">{branch.email ?? 'No email'}</span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={branch.isActive ? 'brand' : 'neutral'}>
                          {branch.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => openEdit(branch)}
                          >
                            View / edit
                          </button>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void toggleStatus(branch)}
                          >
                            {branch.isActive ? 'Deactivate' : 'Activate'}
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
                {pagination.total} {pagination.total === 1 ? 'branch' : 'branches'} · page{' '}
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
