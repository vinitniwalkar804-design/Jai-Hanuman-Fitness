import { useEffect, useState, type FormEvent } from 'react';
import { FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import type { Branch, Pagination } from '../lib/catalog';
import { catalogApi } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import type {
  Member,
  MemberGender,
  MemberGoal,
  MemberInput,
  MemberStatus,
  MemberUpdateInput,
} from '../lib/members';
import {
  MEMBER_GENDERS,
  MEMBER_GOALS,
  MEMBER_STATUSES,
  MEMBER_STATUS_LABELS,
  membersApi,
} from '../lib/members';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface MemberForm {
  userId: string;
  memberCode: string;
  branchId: string;
  status: MemberStatus;
  joiningDate: string;
  dateOfBirth: string;
  gender: MemberGender | '';
  heightCm: string;
  weightKg: string;
  goal: MemberGoal | '';
  bloodGroup: string;
  emergencyName: string;
  emergencyRelationship: string;
  emergencyPhone: string;
  medicalNotes: string;
}

const emptyForm: MemberForm = {
  userId: '',
  memberCode: '',
  branchId: '',
  status: 'active',
  joiningDate: '',
  dateOfBirth: '',
  gender: '',
  heightCm: '',
  weightKg: '',
  goal: '',
  bloodGroup: '',
  emergencyName: '',
  emergencyRelationship: '',
  emergencyPhone: '',
  medicalNotes: '',
};

const GOAL_LABELS: Record<MemberGoal, string> = {
  lose_weight: 'Lose weight',
  gain_muscle: 'Gain muscle',
  endurance: 'Endurance',
  general: 'General fitness',
};

function dateInput(value: string | null): string {
  return value ? value.slice(0, 10) : '';
}

function toForm(member: Member): MemberForm {
  return {
    userId: member.user?.id ?? '',
    memberCode: member.memberCode,
    branchId: member.branch?.id ?? '',
    status: member.status,
    joiningDate: dateInput(member.joiningDate),
    dateOfBirth: dateInput(member.dateOfBirth),
    gender: member.gender ?? '',
    heightCm: member.heightCm?.toString() ?? '',
    weightKg: member.weightKg?.toString() ?? '',
    goal: member.goal ?? '',
    bloodGroup: member.bloodGroup ?? '',
    emergencyName: member.emergencyContact?.name ?? '',
    emergencyRelationship: member.emergencyContact?.relationship ?? '',
    emergencyPhone: member.emergencyContact?.phone ?? '',
    medicalNotes: member.medicalNotes ?? '',
  };
}

function emergencyContact(form: MemberForm): MemberInput['emergencyContact'] | undefined {
  const contact = {
    ...(form.emergencyName.trim() ? { name: form.emergencyName.trim() } : {}),
    ...(form.emergencyRelationship.trim()
      ? { relationship: form.emergencyRelationship.trim() }
      : {}),
    ...(form.emergencyPhone.trim() ? { phone: form.emergencyPhone.trim() } : {}),
  };

  return Object.keys(contact).length > 0 ? contact : undefined;
}

function toCreateInput(form: MemberForm): MemberInput {
  const contact = emergencyContact(form);

  return {
    userId: form.userId.trim(),
    branchId: form.branchId,
    status: form.status,
    ...(form.memberCode.trim() ? { memberCode: form.memberCode.trim() } : {}),
    ...(form.joiningDate ? { joiningDate: form.joiningDate } : {}),
    ...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : {}),
    ...(form.gender ? { gender: form.gender } : {}),
    ...(form.heightCm.trim() ? { heightCm: Number(form.heightCm) } : {}),
    ...(form.weightKg.trim() ? { weightKg: Number(form.weightKg) } : {}),
    ...(form.goal ? { goal: form.goal } : {}),
    ...(form.bloodGroup.trim() ? { bloodGroup: form.bloodGroup.trim() } : {}),
    ...(contact ? { emergencyContact: contact } : {}),
    ...(form.medicalNotes.trim() ? { medicalNotes: form.medicalNotes.trim() } : {}),
  };
}

function toUpdateInput(form: MemberForm, member: Member): MemberUpdateInput {
  const contact = emergencyContact(form);

  return {
    ...(form.memberCode.trim() ? { memberCode: form.memberCode.trim() } : {}),
    ...(form.branchId !== member.branch?.id ? { branchId: form.branchId } : {}),
    ...(form.joiningDate ? { joiningDate: form.joiningDate } : {}),
    dateOfBirth: form.dateOfBirth || null,
    gender: form.gender || null,
    heightCm: form.heightCm.trim() ? Number(form.heightCm) : null,
    weightKg: form.weightKg.trim() ? Number(form.weightKg) : null,
    goal: form.goal || null,
    bloodGroup: form.bloodGroup.trim() || null,
    emergencyContact: contact ?? null,
    medicalNotes: form.medicalNotes.trim() || null,
  };
}

function statusLabel(status: MemberStatus): string {
  return MEMBER_STATUS_LABELS[status];
}

function optionLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function MembersPage() {
  useDocumentTitle('Members');

  const [items, setItems] = useState<Member[]>([]);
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
  const [branchFilter, setBranchFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const branchOptions = branches.filter(
    (branch) => branch.isActive || branch.id === editing?.branch?.id,
  );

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
        const result = await membersApi.listMembers({
          page,
          limit: 20,
          search: search || undefined,
          status: statusFilter === 'all' ? undefined : (statusFilter as MemberStatus),
          branchId: branchFilter === 'all' ? undefined : branchFilter,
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
  }, [page, search, statusFilter, branchFilter, reloadKey]);

  function update<K extends keyof MemberForm>(key: K, value: MemberForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function openCreate() {
    setEditing(null);
    setForm({
      ...emptyForm,
      branchId: branches.find((branch) => branch.isActive)?.id ?? '',
    });
    setActionError(null);
    setFormOpen(true);
  }

  function openEdit(member: Member) {
    setEditing(member);
    setForm(toForm(member));
    setActionError(null);
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);

    if (
      editing &&
      form.status !== editing.status &&
      !window.confirm(
        `Change ${editing.user?.fullName ?? editing.memberCode} from ${statusLabel(
          editing.status,
        )} to ${statusLabel(form.status)}? This does not enable or disable the linked sign-in account.`,
      )
    ) {
      return;
    }

    setSaving(true);

    try {
      if (editing) {
        await membersApi.updateMember(editing.id, toUpdateInput(form, editing));
        if (form.status !== editing.status) {
          await membersApi.setMemberStatus(editing.id, form.status);
        }
      } else {
        await membersApi.createMember(toCreateInput(form));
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

  async function toggleStatus(member: Member) {
    const nextStatus: MemberStatus = member.status === 'active' ? 'inactive' : 'active';
    if (
      !window.confirm(
        `Change ${member.user?.fullName ?? member.memberCode} from ${statusLabel(
          member.status,
        )} to ${statusLabel(nextStatus)}? This does not enable or disable the linked sign-in account.`,
      )
    ) {
      return;
    }

    setActionError(null);
    try {
      await membersApi.setMemberStatus(member.id, nextStatus);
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
        eyebrow="Operations"
        title="Members"
        lede="Search member profiles, maintain fitness and contact details, and manage membership status without creating or bypassing sign-in accounts."
        actions={
          <button type="button" className="button button--primary" onClick={openCreate}>
            Add member profile
          </button>
        }
      />

      <p className="alert alert--info">
        Member sign-in accounts are not created on this screen. Register and verify the member
        account first, then attach its user ID to a profile. Status changes apply to the member
        record only; the linked sign-in account is managed separately.
      </p>

      {formOpen ? (
        <Panel className="catalog-form">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">{editing ? 'Edit member' : 'New member profile'}</p>
              <h2>{editing?.user?.fullName ?? 'Link an existing member account'}</h2>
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
              <strong>
                {editing.user.email} · {editing.memberCode}
              </strong>
              <span>
                Sign-in account: {editing.user.isActive ? 'active' : 'disabled'} · Email{' '}
                {editing.user.isEmailVerified ? 'verified' : 'unverified'} · Joined{' '}
                {formatDate(editing.createdAt)}
              </span>
            </div>
          ) : null}

          <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
            {!editing ? (
              <FormField
                label="Existing user ID"
                value={form.userId}
                onChange={(event) => update('userId', event.target.value)}
                hint="The account must have the member role, be active and have a verified email."
                required
                pattern="[a-fA-F0-9]{24}"
                maxLength={24}
              />
            ) : null}
            <FormField
              label="Member code"
              value={form.memberCode}
              onChange={(event) => update('memberCode', event.target.value)}
              hint={
                editing ? 'Stable human-readable identifier.' : 'Leave blank to generate JHF000000.'
              }
              required={Boolean(editing)}
              minLength={3}
              maxLength={32}
            />
            <SelectField
              label="Home branch"
              value={form.branchId}
              onChange={(event) => update('branchId', event.target.value)}
              required
            >
              <option value="">Select a branch</option>
              {branchOptions.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name} · {branch.city}
                  {branch.isActive ? '' : ' (inactive)'}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Member status"
              value={form.status}
              onChange={(event) => update('status', event.target.value as MemberStatus)}
            >
              {MEMBER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </SelectField>
            <FormField
              label="Joining date"
              type="date"
              value={form.joiningDate}
              onChange={(event) => update('joiningDate', event.target.value)}
            />
            <FormField
              label="Date of birth"
              type="date"
              value={form.dateOfBirth}
              onChange={(event) => update('dateOfBirth', event.target.value)}
            />
            <SelectField
              label="Gender"
              value={form.gender}
              onChange={(event) => update('gender', event.target.value as MemberGender | '')}
            >
              <option value="">Not specified</option>
              {MEMBER_GENDERS.map((gender) => (
                <option key={gender} value={gender}>
                  {optionLabel(gender)}
                </option>
              ))}
            </SelectField>
            <FormField
              label="Height (cm)"
              type="number"
              min={30}
              max={300}
              step={0.1}
              value={form.heightCm}
              onChange={(event) => update('heightCm', event.target.value)}
            />
            <FormField
              label="Weight (kg)"
              type="number"
              min={20}
              max={500}
              step={0.1}
              value={form.weightKg}
              onChange={(event) => update('weightKg', event.target.value)}
            />
            <SelectField
              label="Fitness goal"
              value={form.goal}
              onChange={(event) => update('goal', event.target.value as MemberGoal | '')}
            >
              <option value="">Not specified</option>
              {MEMBER_GOALS.map((goal) => (
                <option key={goal} value={goal}>
                  {GOAL_LABELS[goal]}
                </option>
              ))}
            </SelectField>
            <FormField
              label="Blood group"
              value={form.bloodGroup}
              onChange={(event) => update('bloodGroup', event.target.value)}
              maxLength={8}
            />
            <FormField
              label="Emergency contact name"
              value={form.emergencyName}
              onChange={(event) => update('emergencyName', event.target.value)}
              maxLength={80}
            />
            <FormField
              label="Emergency relationship"
              value={form.emergencyRelationship}
              onChange={(event) => update('emergencyRelationship', event.target.value)}
              maxLength={60}
            />
            <FormField
              label="Emergency phone"
              value={form.emergencyPhone}
              onChange={(event) => update('emergencyPhone', event.target.value)}
              inputMode="tel"
              maxLength={24}
            />
            <TextAreaField
              label="Medical notes"
              rows={3}
              maxLength={2000}
              value={form.medicalNotes}
              onChange={(event) => update('medicalNotes', event.target.value)}
              hint="For staff use only."
            />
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
            <label className="sr-only" htmlFor="member-search">
              Search members
            </label>
            <input
              id="member-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search member code, name, email or phone"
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
            {MEMBER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Branch"
            value={branchFilter}
            onChange={(event) => {
              setBranchFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
                {branch.isActive ? '' : ' (inactive)'}
              </option>
            ))}
          </SelectField>
        </div>

        {loading ? <LoadingState label="Loading members" /> : null}
        {!loading && error ? (
          <ErrorState message={error} onAction={() => setReloadKey((value) => value + 1)} />
        ) : null}
        {!loading && !error && items.length === 0 ? (
          <div className="empty-state">
            <h2>{search ? 'No members match this search' : 'No member profiles yet'}</h2>
            <p>Link a verified member account to create the first gym profile.</p>
          </div>
        ) : null}
        {!loading && !error && items.length > 0 ? (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Branch</th>
                    <th scope="col">Profile</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((member) => (
                    <tr key={member.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{member.user?.fullName ?? 'Missing account'}</strong>
                          <span className="cell-muted">{member.memberCode}</span>
                          <span className="cell-muted">
                            {member.user?.email ?? 'No linked account'}
                          </span>
                          {member.user?.phone ? (
                            <span className="cell-muted">{member.user.phone}</span>
                          ) : null}
                          {member.user && !member.user.isActive ? (
                            <span className="cell-muted">Sign-in account disabled</span>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span>{member.branch?.name ?? 'Unassigned'}</span>
                          <span className="cell-muted">{member.branch?.city ?? '—'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span>{member.goal ? GOAL_LABELS[member.goal] : 'Goal not set'}</span>
                          <span className="cell-muted">
                            {member.heightCm !== null || member.weightKg !== null
                              ? `${member.heightCm ?? '—'} cm · ${member.weightKg ?? '—'} kg`
                              : 'Measurements not set'}
                          </span>
                          <span className="cell-muted">
                            Joined {member.joiningDate ? formatDate(member.joiningDate) : '—'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={member.status === 'active' ? 'brand' : 'neutral'}>
                          {statusLabel(member.status)}
                        </Badge>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => openEdit(member)}
                          >
                            View / edit
                          </button>
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void toggleStatus(member)}
                          >
                            {member.status === 'active' ? 'Deactivate' : 'Activate'}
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
                {pagination.total} {pagination.total === 1 ? 'member' : 'members'} · page{' '}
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
