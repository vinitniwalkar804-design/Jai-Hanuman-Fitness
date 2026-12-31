import { useCallback, useEffect, useState } from 'react';
import { SelectField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { getErrorMessage } from '../lib/errors';
import { formatDate, formatDuration, formatInr } from '../lib/format';
import {
  activateSubscription,
  cancelSubscription,
  listSubscriptions,
  updateSubscription,
} from '../lib/subscriptions';
import type {
  AdminSubscription,
  SubscriptionPagination,
  SubscriptionStatus,
} from '../lib/subscriptions';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  pending_payment: 'Pending payment',
  active: 'Active',
  expired: 'Expired',
  cancelled: 'Cancelled',
  paused: 'Paused',
  refunded: 'Refunded',
};

export default function SubscriptionsPage() {
  useDocumentTitle('Subscriptions');

  const [items, setItems] = useState<AdminSubscription[]>([]);
  const [pagination, setPagination] = useState<SubscriptionPagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SubscriptionStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const result = await listSubscriptions({
          status: status || undefined,
          page,
          limit: 20,
        });

        if (!cancelled) {
          setItems(result.items);
          setPagination(result.pagination);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(getErrorMessage(loadError, 'Failed to load subscriptions.'));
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

  const runAction = useCallback(async (id: string, action: () => Promise<unknown>) => {
    setBusyId(id);
    setActionError(null);

    try {
      await action();
      setReloadKey((key) => key + 1);
    } catch (actionFailure) {
      setActionError(getErrorMessage(actionFailure, 'The subscription could not be updated.'));
    } finally {
      setBusyId(null);
    }
  }, []);

  function onActivate(subscription: AdminSubscription) {
    if (!window.confirm(`Activate the ${subscription.planName} subscription?`)) {
      return;
    }

    void runAction(subscription.id, () => activateSubscription(subscription.id));
  }

  function onCancel(subscription: AdminSubscription) {
    const reason = window.prompt(
      `Reason for cancelling the ${subscription.planName} subscription?`,
    );

    if (reason === null) {
      return;
    }

    void runAction(subscription.id, () =>
      cancelSubscription(subscription.id, reason.trim() || undefined),
    );
  }

  function onPause(subscription: AdminSubscription) {
    void runAction(subscription.id, () =>
      updateSubscription(subscription.id, { status: 'paused' }),
    );
  }

  function onResume(subscription: AdminSubscription) {
    void runAction(subscription.id, () =>
      updateSubscription(subscription.id, { status: 'active' }),
    );
  }

  return (
    <section className="page">
      <PageHeader
        title="Subscriptions"
        lede="Track lifecycle, activate pending payments, and manage renewals."
      />

      {actionError ? (
        <div className="alert alert--error" role="alert">
          {actionError}
        </div>
      ) : null}

      <Panel>
        <div className="catalog-toolbar">
          <SelectField
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as SubscriptionStatus | '');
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
          <LoadingState label="Loading subscriptions" />
        ) : error ? (
          <ErrorState
            title="Subscriptions could not be loaded"
            message={error}
            onAction={() => setReloadKey((key) => key + 1)}
          />
        ) : items.length === 0 ? (
          <div className="empty-state">
            <h2>No subscriptions found</h2>
            <p>Try a different status filter.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Plan</th>
                    <th scope="col">Status</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Start</th>
                    <th scope="col">End</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((subscription) => {
                    const busy = busyId === subscription.id;

                    return (
                      <tr key={subscription.id}>
                        <td>
                          <div className="cell-stack">
                            <strong>{subscription.planName}</strong>
                            <span className="cell-muted">
                              {formatDuration(subscription.durationDays)}
                            </span>
                          </div>
                        </td>
                        <td>
                          <Badge tone={subscription.status === 'active' ? 'brand' : 'neutral'}>
                            {STATUS_LABELS[subscription.status]}
                          </Badge>
                        </td>
                        <td>{formatInr(subscription.finalAmountPaise)}</td>
                        <td>{formatDate(subscription.startDate)}</td>
                        <td>{formatDate(subscription.endDate)}</td>
                        <td>
                          <div className="row-actions">
                            {subscription.status === 'pending_payment' ? (
                              <button
                                type="button"
                                className="button button--small"
                                disabled={busy}
                                onClick={() => onActivate(subscription)}
                              >
                                Activate
                              </button>
                            ) : null}
                            {subscription.status === 'active' ? (
                              <button
                                type="button"
                                className="button button--small"
                                disabled={busy}
                                onClick={() => onPause(subscription)}
                              >
                                Pause
                              </button>
                            ) : null}
                            {subscription.status === 'paused' ? (
                              <button
                                type="button"
                                className="button button--small"
                                disabled={busy}
                                onClick={() => onResume(subscription)}
                              >
                                Resume
                              </button>
                            ) : null}
                            {subscription.status === 'active' ||
                            subscription.status === 'pending_payment' ||
                            subscription.status === 'paused' ? (
                              <button
                                type="button"
                                className="button button--ghost button--small"
                                disabled={busy}
                                onClick={() => onCancel(subscription)}
                              >
                                Cancel
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <p>
                {pagination.total} {pagination.total === 1 ? 'subscription' : 'subscriptions'} ·
                page {pagination.page} of {Math.max(1, pagination.totalPages)}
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
