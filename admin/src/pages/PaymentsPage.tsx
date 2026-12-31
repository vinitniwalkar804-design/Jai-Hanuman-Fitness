import { useCallback, useEffect, useState } from 'react';
import { SelectField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { StatCard } from '../components/ui/StatCard';
import { getErrorMessage } from '../lib/errors';
import { formatDate, formatInr } from '../lib/format';
import { getReconciliationReport, listPayments, runReconciliation } from '../lib/payments';
import type {
  AdminPayment,
  AdminPaymentStatus,
  PaymentPagination,
  ReconciliationReport,
} from '../lib/payments';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const STATUS_LABELS: Record<AdminPaymentStatus, string> = {
  created: 'Created',
  authorized: 'Authorized',
  captured: 'Captured',
  reconciliation_required: 'Reconciliation required',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
};

function statusTone(status: AdminPaymentStatus): 'neutral' | 'brand' {
  return status === 'captured' || status === 'reconciliation_required' ? 'brand' : 'neutral';
}

export default function PaymentsPage() {
  useDocumentTitle('Payments');

  const [items, setItems] = useState<AdminPayment[]>([]);
  const [pagination, setPagination] = useState<PaymentPagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AdminPaymentStatus | ''>('');
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runSummary, setRunSummary] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [paymentResult, reconciliation] = await Promise.all([
          listPayments({ status: status || undefined, page, limit: 20 }),
          getReconciliationReport(50),
        ]);

        if (!cancelled) {
          setItems(paymentResult.items);
          setPagination(paymentResult.pagination);
          setReport(reconciliation);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(getErrorMessage(loadError, 'Failed to load payments.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [status, page, reloadKey]);

  const onRunReconciliation = useCallback(async () => {
    if (
      !window.confirm(
        'Run reconciliation? This applies safe repairs only (no refunds or captures) and is safe to run repeatedly.',
      )
    ) {
      return;
    }

    setRunning(true);
    setActionError(null);
    setRunSummary(null);

    try {
      const summary = await runReconciliation();
      setRunSummary(
        `Scanned ${summary.scanned}: ${summary.resolved} resolved, ${summary.flagged} flagged, ${summary.activated} activated, ${summary.reviewed} reviewed.`,
      );
      setReloadKey((key) => key + 1);
    } catch (runError) {
      setActionError(getErrorMessage(runError, 'Reconciliation could not be run.'));
    } finally {
      setRunning(false);
    }
  }, []);

  return (
    <section className="page">
      <PageHeader
        title="Payments"
        lede="Payment history, reconciliation cases and safe manual repair."
        actions={
          <button
            type="button"
            className="button button--small"
            disabled={running || loading}
            onClick={() => void onRunReconciliation()}
          >
            {running ? 'Running…' : 'Run reconciliation'}
          </button>
        }
      />

      {actionError ? (
        <div className="alert alert--error" role="alert">
          {actionError}
        </div>
      ) : null}

      {runSummary ? (
        <div className="alert alert--info" role="status">
          {runSummary}
        </div>
      ) : null}

      <Panel>
        <h2>Reconciliation</h2>

        {report ? (
          <>
            <div className="stat-grid">
              <StatCard
                label="Flagged"
                value={String(report.summary.flagged)}
                hint="Captured payments awaiting a manual decision"
              />
              <StatCard
                label="Drifted captures"
                value={String(report.summary.driftedCaptured)}
                hint="Captured without an active membership"
              />
              <StatCard
                label="Active without capture"
                value={String(report.summary.activeWithoutCapture)}
                hint="Usually manual/offline activations"
              />
            </div>
            {report.flagged.length > 0 ? (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Payment</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Flagged</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.flagged.map((payment) => (
                      <tr key={payment.id}>
                        <td>{payment.paymentId ?? payment.orderId ?? payment.id}</td>
                        <td>{formatInr(payment.amountPaise)}</td>
                        <td>{payment.reconciliationReason ?? '—'}</td>
                        <td>
                          {payment.reconciliationAt ? formatDate(payment.reconciliationAt) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="cell-muted">No payments require reconciliation.</p>
            )}
          </>
        ) : null}
      </Panel>

      <Panel>
        <div className="catalog-toolbar">
          <SelectField
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as AdminPaymentStatus | '');
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>

        {loading ? (
          <LoadingState label="Loading payments" />
        ) : error ? (
          <ErrorState
            title="Payments could not be loaded"
            message={error}
            onAction={() => setReloadKey((key) => key + 1)}
          />
        ) : items.length === 0 ? (
          <div className="empty-state">
            <h2>No payments found</h2>
            <p>Try a different status filter.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Order / Payment</th>
                    <th scope="col">Status</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((payment) => (
                    <tr key={payment.id}>
                      <td>
                        <div className="cell-stack">
                          <strong>{payment.orderId ?? payment.id}</strong>
                          <span className="cell-muted">{payment.paymentId ?? '—'}</span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={statusTone(payment.status)}>
                          {STATUS_LABELS[payment.status]}
                        </Badge>
                      </td>
                      <td>{formatInr(payment.amountPaise)}</td>
                      <td>{formatDate(payment.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <p>
                {pagination.total} {pagination.total === 1 ? 'payment' : 'payments'} · page{' '}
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
        )}
      </Panel>
    </section>
  );
}
