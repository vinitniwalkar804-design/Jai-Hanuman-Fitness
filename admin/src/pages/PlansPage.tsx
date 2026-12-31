import { useEffect, useState, type FormEvent } from 'react';
import { CheckboxField, FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import type { Branch, MembershipPlan, Pagination, PlanInput } from '../lib/catalog';
import { catalogApi } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { formatDuration, formatInr } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface PlanForm {
  name: string;
  slug: string;
  description: string;
  durationDays: string;
  priceRupees: string;
  branchIds: string[];
  features: string;
  displayOrder: string;
}

const emptyForm: PlanForm = {
  name: '',
  slug: '',
  description: '',
  durationDays: '30',
  priceRupees: '',
  branchIds: [],
  features: '',
  displayOrder: '0',
};

function toForm(plan: MembershipPlan): PlanForm {
  return {
    name: plan.name,
    slug: plan.slug,
    description: plan.description,
    durationDays: String(plan.durationDays),
    priceRupees: (plan.pricePaise / 100).toFixed(2),
    branchIds: plan.branchIds,
    features: plan.features.join('\n'),
    displayOrder: String(plan.displayOrder),
  };
}

function parseFeatures(value: string): string[] {
  return value
    .split('\n')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function priceToPaise(value: string): number {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    throw new Error('Enter a rupee price with up to two decimal places.');
  }

  const paise = Math.round(Number(trimmed) * 100);
  if (!Number.isSafeInteger(paise) || paise < 1) {
    throw new Error('The plan price must be at least ₹0.01.');
  }
  return paise;
}

function toInput(form: PlanForm): PlanInput {
  return {
    name: form.name.trim(),
    ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
    description: form.description.trim(),
    durationDays: Number(form.durationDays),
    pricePaise: priceToPaise(form.priceRupees),
    branchIds: form.branchIds,
    features: parseFeatures(form.features),
    displayOrder: form.displayOrder.trim() ? Number(form.displayOrder) : 0,
  };
}

export default function PlansPage() {
  useDocumentTitle('Plans');

  const [items, setItems] = useState<MembershipPlan[]>([]);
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
  const [editing, setEditing] = useState<MembershipPlan | null>(null);
  const [form, setForm] = useState<PlanForm>(emptyForm);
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
        const result = await catalogApi.listPlans({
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

  function update<K extends keyof PlanForm>(key: K, value: PlanForm[K]) {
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

  function openEdit(plan: MembershipPlan) {
    setEditing(plan);
    setForm(toForm(plan));
    setActionError(null);
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setActionError(null);

    try {
      const input = toInput(form);
      if (editing) {
        await catalogApi.updatePlan(editing.id, input);
      } else {
        await catalogApi.createPlan(input);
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

  async function toggleStatus(plan: MembershipPlan) {
    if (
      plan.isActive &&
      !window.confirm(`Deactivate ${plan.name}? It will be hidden from the public website.`)
    ) {
      return;
    }

    setActionError(null);
    try {
      await catalogApi.setPlanStatus(plan.id, !plan.isActive);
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
        eyebrow="Revenue"
        title="Membership plans"
        lede="Publish pricing and branch availability. Deactivating a plan is reversible."
        actions={
          <button type="button" className="button button--primary" onClick={openCreate}>
            Add plan
          </button>
        }
      />

      {formOpen ? (
        <Panel className="catalog-form">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">{editing ? 'Edit plan' : 'New plan'}</p>
              <h2>{editing ? editing.name : 'Create a membership plan'}</h2>
            </div>
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => setFormOpen(false)}
            >
              Close
            </button>
          </div>

          <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
            <FormField
              label="Plan name"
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
              label="Duration (days)"
              type="number"
              min={1}
              max={3650}
              step={1}
              value={form.durationDays}
              onChange={(event) => update('durationDays', event.target.value)}
              required
            />
            <FormField
              label="Price (INR)"
              type="number"
              min={0.01}
              step={0.01}
              value={form.priceRupees}
              onChange={(event) => update('priceRupees', event.target.value)}
              hint="Enter the amount in rupees."
              required
            />
            <FormField
              label="Display order"
              type="number"
              min={0}
              max={9999}
              step={1}
              value={form.displayOrder}
              onChange={(event) => update('displayOrder', event.target.value)}
              hint="Lower numbers appear first."
            />
            <TextAreaField
              label="Description"
              rows={4}
              minLength={10}
              maxLength={2000}
              value={form.description}
              onChange={(event) => update('description', event.target.value)}
              required
            />
            <TextAreaField
              label="Features"
              rows={5}
              value={form.features}
              onChange={(event) => update('features', event.target.value)}
              hint="One feature per line. Leave empty to publish no feature list."
            />
            <fieldset className="checkbox-group form-field--wide">
              <legend>Branch availability</legend>
              <p className="form-hint">
                Leave every branch unchecked to make the plan available at all branches.
              </p>
              {activeBranches.length === 0 ? (
                <p className="form-hint">No active branches are available.</p>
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
              {form.branchIds.length === 0 ? (
                <p className="form-hint">
                  Current selection: <strong>All branches</strong>.
                </p>
              ) : null}
            </fieldset>
            {actionError ? (
              <p className="alert alert--error form-field--wide" role="alert">
                {actionError}
              </p>
            ) : null}
            <div className="form-actions form-field--wide">
              <button type="submit" className="button button--primary" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Create plan'}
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
            <label className="sr-only" htmlFor="plan-search">
              Search plans
            </label>
            <input
              id="plan-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search plan name or description"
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

        {loading ? <LoadingState label="Loading membership plans" /> : null}
        {!loading && error ? (
          <ErrorState message={error} onAction={() => setReloadKey((value) => value + 1)} />
        ) : null}
        {!loading && !error && items.length === 0 ? (
          <div className="empty-state">
            <h2>{search ? 'No plans match this search' : 'No membership plans yet'}</h2>
            <p>Create a plan to publish pricing on the public membership page.</p>
          </div>
        ) : null}
        {!loading && !error && items.length > 0 ? (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Plan</th>
                    <th scope="col">Price</th>
                    <th scope="col">Availability</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((plan) => (
                    <tr key={plan.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{plan.name}</strong>
                          <span className="cell-muted">/{plan.slug}</span>
                          <span className="cell-muted">{formatDuration(plan.durationDays)}</span>
                        </div>
                      </td>
                      <td>
                        <strong>{formatInr(plan.pricePaise)}</strong>
                      </td>
                      <td>
                        <div className="cell-stack">
                          {plan.branchIds.length === 0 ? (
                            <span>All branches</span>
                          ) : plan.branches.length > 0 ? (
                            plan.branches.map((branch) => (
                              <span key={branch.id}>
                                {branch.name}
                                {branch.isActive ? '' : ' (inactive)'}
                              </span>
                            ))
                          ) : (
                            <span className="cell-muted">No existing branches</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Badge tone={plan.isActive ? 'brand' : 'neutral'}>
                          {plan.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => openEdit(plan)}
                          >
                            View / edit
                          </button>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void toggleStatus(plan)}
                          >
                            {plan.isActive ? 'Deactivate' : 'Activate'}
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
                {pagination.total} {pagination.total === 1 ? 'plan' : 'plans'} · page{' '}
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
