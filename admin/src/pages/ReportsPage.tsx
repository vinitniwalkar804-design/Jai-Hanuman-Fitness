import { useCallback, useEffect, useState } from 'react';
import { BarChart, DonutChart, LineChart } from '../components/analytics/ReportsCharts';
import { FormField, SelectField } from '../components/catalog/Fields';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { StatCard } from '../components/ui/StatCard';
import { catalogApi, type Branch } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { formatInr } from '../lib/format';
import {
  reportsApi,
  type AnalyticsFilters,
  type AnalyticsPreset,
  type AttendanceAnalytics,
  type BranchComparison,
  type MembersAnalytics,
  type ReportKind,
  type RevenueAnalytics,
  type SubscriptionsAnalytics,
  type TrainersAnalytics,
} from '../lib/reports';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface ReportData {
  members: MembersAnalytics;
  subscriptions: SubscriptionsAnalytics;
  revenue: RevenueAnalytics;
  attendance: AttendanceAnalytics;
  trainers: TrainersAnalytics;
  branches: BranchComparison;
}

const PRESET_LABELS: Record<AnalyticsPreset, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  this_month: 'This month',
  last_month: 'Last month',
  custom: 'Custom range',
};

const EXPORT_KINDS: Array<{ kind: ReportKind; label: string }> = [
  { kind: 'members', label: 'Members CSV' },
  { kind: 'subscriptions', label: 'Subscriptions CSV' },
  { kind: 'payments', label: 'Payments CSV' },
  { kind: 'attendance', label: 'Attendance CSV' },
  { kind: 'trainers', label: 'Trainers CSV' },
  { kind: 'branches', label: 'Branches CSV' },
];

function istToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function titleCase(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function shortDate(key: string): string {
  const date = new Date(`${key}T00:00:00Z`);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function breakdownItems(values: Record<string, number>) {
  return Object.entries(values)
    .filter(([, value]) => value > 0)
    .map(([key, value]) => ({
      label: titleCase(key),
      value,
      valueLabel: value.toLocaleString('en-IN'),
    }))
    .sort((a, b) => b.value - a.value);
}

export default function ReportsPage() {
  useDocumentTitle('Reports');

  const [filters, setFilters] = useState<AnalyticsFilters>({ preset: '30d' });
  const [branches, setBranches] = useState<Branch[]>([]);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exporting, setExporting] = useState<ReportKind | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const customRangeIncomplete = filters.preset === 'custom' && (!filters.from || !filters.to);
  const isLoading = loading && !customRangeIncomplete;

  const updateFilters = useCallback((updater: (current: AnalyticsFilters) => AnalyticsFilters) => {
    setLoading(true);
    setError(null);
    setFilters(updater);
  }, []);

  const refreshReports = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    catalogApi
      .listBranches({ isActive: true, limit: 100 })
      .then((result) => {
        if (!cancelled) {
          setBranches(result.items);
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
    if (filters.preset === 'custom' && (!filters.from || !filters.to)) {
      return;
    }

    let cancelled = false;

    Promise.all([
      reportsApi.members(filters),
      reportsApi.subscriptions(filters),
      reportsApi.revenue(filters),
      reportsApi.attendance(filters),
      reportsApi.trainers(filters),
      reportsApi.branches(filters),
    ])
      .then(([members, subscriptions, revenue, attendance, trainers, branchComparison]) => {
        if (!cancelled) {
          setData({
            members,
            subscriptions,
            revenue,
            attendance,
            trainers,
            branches: branchComparison,
          });
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(getErrorMessage(loadError, 'Reports could not be loaded.'));
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filters, reloadKey]);

  const onDownload = useCallback(
    async (kind: ReportKind, label: string) => {
      setExporting(kind);
      setExportError(null);
      setExportMessage(null);

      try {
        await reportsApi.download(kind, filters);
        setExportMessage(`${label} downloaded.`);
      } catch (downloadError) {
        setExportError(getErrorMessage(downloadError, 'The report could not be downloaded.'));
      } finally {
        setExporting(null);
      }
    },
    [filters],
  );

  const changePreset = (preset: AnalyticsPreset) => {
    updateFilters((current) => ({
      ...current,
      preset,
      ...(preset === 'custom' && !current.from ? { from: istToday(), to: istToday() } : {}),
    }));
  };

  const rangeLabel = data
    ? `${data.members.range.from} to ${data.members.range.to}`
    : `${PRESET_LABELS[filters.preset]}`;
  const hasData =
    data !== null &&
    (data.members.totalMembers > 0 ||
      data.subscriptions.subscriptionsCreatedInPeriod > 0 ||
      data.revenue.capturedPayments > 0 ||
      data.attendance.totalVisits > 0 ||
      data.trainers.sessionsInPeriod > 0);

  return (
    <section className="page">
      <PageHeader
        eyebrow="System"
        title="Reports & Analytics"
        lede="Review membership, revenue, attendance and training activity."
        actions={
          <button
            type="button"
            className="button button--small button--ghost"
            onClick={refreshReports}
            disabled={isLoading}
          >
            Refresh reports
          </button>
        }
      />

      <Panel className="report-filters">
        <div className="report-filters__grid">
          <SelectField
            label="Period"
            value={filters.preset}
            onChange={(event) => changePreset(event.target.value as AnalyticsPreset)}
          >
            {Object.entries(PRESET_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Branch"
            value={filters.branchId ?? ''}
            onChange={(event) =>
              updateFilters((current) => ({
                ...current,
                branchId: event.target.value || undefined,
              }))
            }
          >
            <option value="">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
          {filters.preset === 'custom' ? (
            <>
              <FormField
                label="From"
                type="date"
                value={filters.from ?? ''}
                max={filters.to}
                onChange={(event) =>
                  updateFilters((current) => ({ ...current, from: event.target.value }))
                }
              />
              <FormField
                label="To"
                type="date"
                value={filters.to ?? ''}
                min={filters.from}
                onChange={(event) =>
                  updateFilters((current) => ({ ...current, to: event.target.value }))
                }
              />
            </>
          ) : null}
        </div>
        <p className="report-filters__range">Reporting period: {rangeLabel}</p>
      </Panel>

      {exportError ? <ErrorState title="Download failed" message={exportError} /> : null}
      {exportMessage ? (
        <p className="report-notice report-notice--success">{exportMessage}</p>
      ) : null}

      {isLoading ? <LoadingState label="Building reports…" /> : null}
      {!isLoading && !customRangeIncomplete && error ? (
        <ErrorState
          title="Reports could not be loaded"
          message={error}
          actionLabel="Retry"
          onAction={refreshReports}
        />
      ) : null}
      {!isLoading && !error && customRangeIncomplete ? (
        <ErrorState
          title="Choose a date range"
          message="Select both a start and end date to view reports."
        />
      ) : null}
      {!isLoading && !error && !customRangeIncomplete && data && !hasData ? (
        <p className="report-notice">
          No activity was recorded in this period. Try a wider date range.
        </p>
      ) : null}

      {!isLoading && !error && !customRangeIncomplete && data ? (
        <div className="report-content">
          <div className="stat-grid report-kpis">
            <StatCard
              label="Total members"
              value={data.members.totalMembers.toLocaleString('en-IN')}
              hint={`${data.members.newMembers} new in period`}
            />
            <StatCard
              label="Active members"
              value={data.members.activeMembers.toLocaleString('en-IN')}
              hint="Verified active accounts"
            />
            <StatCard
              label="Active paid subscriptions"
              value={data.subscriptions.activePaidSubscriptions.toLocaleString('en-IN')}
              hint={`${data.subscriptions.pendingPaymentSubscriptions} payment pending`}
            />
            <StatCard
              label="Captured revenue"
              value={formatInr(data.revenue.capturedPaise)}
              hint={`${data.revenue.capturedPayments} verified payments`}
            />
            <StatCard
              label="Gym visits"
              value={data.attendance.totalVisits.toLocaleString('en-IN')}
              hint={`${data.attendance.uniqueMembers} unique members`}
            />
            <StatCard
              label="Checked in now"
              value={data.attendance.checkedInNow.toLocaleString('en-IN')}
              hint={`${data.trainers.upcomingSessions} upcoming sessions`}
            />
          </div>

          <div className="report-grid">
            <LineChart
              title="Captured revenue"
              points={data.revenue.series.daily}
              valueLabel={formatInr}
              labelLabel={shortDate}
            />
            <LineChart
              title="New member registrations"
              points={data.members.series.daily}
              valueLabel={(value) => value.toLocaleString('en-IN')}
              labelLabel={shortDate}
            />
            <DonutChart
              title="Subscription status"
              items={breakdownItems(data.subscriptions.statusBreakdown)}
              totalLabel="subscriptions"
            />
            <DonutChart
              title="Visits by branch"
              items={breakdownItems(
                Object.fromEntries(
                  data.attendance.branchDistribution.map((branch) => [branch.name, branch.count]),
                ),
              )}
              totalLabel="visits"
            />
            <BarChart
              title="Plan popularity"
              items={data.subscriptions.planPopularity.slice(0, 8).map((plan) => ({
                label: plan.name,
                value: plan.count,
                valueLabel: plan.count.toLocaleString('en-IN'),
              }))}
            />
            <BarChart
              title="Sessions by trainer"
              items={data.trainers.byTrainer.slice(0, 8).map((trainer) => ({
                label: trainer.name,
                value: trainer.sessionCount,
                valueLabel: trainer.sessionCount.toLocaleString('en-IN'),
              }))}
              color="var(--success)"
            />
          </div>

          <div className="report-grid report-grid--tables">
            <Panel className="report-table-panel">
              <h3>Branch comparison</h3>
              {data.branches.branches.length === 0 ? (
                <p className="report-chart__empty">No branch activity in this period.</p>
              ) : (
                <div className="report-table-scroll">
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th scope="col">Branch</th>
                        <th scope="col">Members</th>
                        <th scope="col">Active plans</th>
                        <th scope="col">Revenue</th>
                        <th scope="col">Visits</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.branches.branches.map((branch) => (
                        <tr key={branch.id}>
                          <td>{branch.name}</td>
                          <td>{branch.totalMembers}</td>
                          <td>{branch.activePaidSubscriptions}</td>
                          <td>{formatInr(branch.capturedPaise)}</td>
                          <td>{branch.visits}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Panel className="report-table-panel">
              <h3>Trainer utilization</h3>
              {data.trainers.byTrainer.length === 0 ? (
                <p className="report-chart__empty">No trainers in scope.</p>
              ) : (
                <div className="report-table-scroll">
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th scope="col">Trainer</th>
                        <th scope="col">Sessions</th>
                        <th scope="col">Booked</th>
                        <th scope="col">Utilization</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.trainers.byTrainer.map((trainer) => (
                        <tr key={trainer.id}>
                          <td>{trainer.name}</td>
                          <td>{trainer.sessionCount}</td>
                          <td>{trainer.bookedMinutes} min</td>
                          <td>
                            {trainer.utilizationPercent === null
                              ? 'Not available'
                              : `${trainer.utilizationPercent}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>

          <Panel className="report-export">
            <h3>Export reports</h3>
            <p>
              Exports use the selected filters, are generated on the server and never include member
              contact details.
            </p>
            <div className="report-export__actions">
              {EXPORT_KINDS.map(({ kind, label }) => (
                <button
                  key={kind}
                  type="button"
                  className="button button--small button--ghost"
                  disabled={exporting !== null}
                  onClick={() => void onDownload(kind, label)}
                >
                  {exporting === kind ? 'Preparing…' : label}
                </button>
              ))}
            </div>
          </Panel>

          <Panel className="report-notes">
            <h3>Definitions and limits</h3>
            <ul>
              {[
                ...data.revenue.notes,
                ...data.members.notes,
                ...data.subscriptions.notes,
                ...data.attendance.notes,
                ...data.trainers.notes,
              ].map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}
    </section>
  );
}
