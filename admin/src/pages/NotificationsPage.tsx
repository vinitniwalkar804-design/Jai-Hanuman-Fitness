import { useState } from 'react';
import { SelectField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { StatCard } from '../components/ui/StatCard';
import { useNotifications } from '../lib/NotificationContext';
import { getErrorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const CATEGORY_LABELS: Record<string, string> = {
  system: 'System',
  training: 'Training',
  membership: 'Membership',
};

function categoryLabel(category: string): string {
  return (
    CATEGORY_LABELS[category] ??
    category
      .split(/[._-]/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

export default function NotificationsPage() {
  useDocumentTitle('Notifications');

  const {
    items,
    pagination,
    unreadCount,
    loading,
    error,
    connectionState,
    socketError,
    query,
    setQuery,
    refresh,
    markRead,
    markAllRead,
  } = useNotifications();
  const [actionError, setActionError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const connected = connectionState === 'connected';
  const total = pagination.total;

  async function handleMarkAll() {
    setActionError(null);
    setMarkingAll(true);

    try {
      await markAllRead();
    } catch (markError) {
      setActionError(getErrorMessage(markError, 'Notifications could not be updated.'));
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleMarkOne(id: string) {
    setActionError(null);

    try {
      await markRead(id);
    } catch (markError) {
      setActionError(getErrorMessage(markError, 'Notification could not be updated.'));
    }
  }

  return (
    <section className="page">
      <PageHeader
        eyebrow="System"
        title="Notifications"
        lede="Stay on top of system and training updates for your account."
        actions={
          <>
            <button
              type="button"
              className="button button--small"
              onClick={refresh}
              disabled={loading}
            >
              Refresh
            </button>
            <button
              type="button"
              className="button button--primary button--small"
              onClick={() => void handleMarkAll()}
              disabled={unreadCount === 0 || markingAll}
            >
              {markingAll ? 'Updating…' : 'Mark all as read'}
            </button>
          </>
        }
      />

      {actionError ? (
        <div className="alert alert--error" role="alert">
          {actionError}
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label="Unread"
          value={String(unreadCount)}
          hint="Admin notifications not yet marked as read"
        />
        <StatCard label="In view" value={String(items.length)} hint="Notifications on this page" />
        <StatCard
          label="Live updates"
          value={connected ? 'On' : 'Off'}
          hint={connected ? 'Listening for new admin alerts' : 'Reconnecting or socket unavailable'}
        />
      </div>

      <Panel>
        <div className="catalog-toolbar notification-toolbar">
          <SelectField
            label="Show"
            value={query.unreadOnly ? 'unread' : 'all'}
            onChange={(event) =>
              setQuery({
                page: 1,
                limit: query.limit,
                unreadOnly: event.target.value === 'unread',
              })
            }
          >
            <option value="all">All notifications</option>
            <option value="unread">Unread only</option>
          </SelectField>
          <div className="notification-connection">
            <Badge tone={connected ? 'brand' : 'neutral'}>
              {connected ? 'Connected' : 'Disconnected'}
            </Badge>
            {connected ? null : (
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={refresh}
              >
                Refresh now
              </button>
            )}
          </div>
        </div>

        {connected ? null : (
          <p className="alert alert--info notification-alert" role="status">
            {socketError ??
              'Live updates are disconnected. Refresh to load the latest notifications.'}
          </p>
        )}

        {loading ? (
          <LoadingState label="Loading notifications" />
        ) : error ? (
          <ErrorState
            title="Notifications could not be loaded"
            message={error}
            onAction={refresh}
          />
        ) : items.length === 0 ? (
          <div className="empty-state">
            <h2>{query.unreadOnly ? 'No unread notifications' : 'No notifications yet'}</h2>
            <p>
              {query.unreadOnly
                ? 'Switch to all notifications to see the full history.'
                : 'New system and training alerts will appear here.'}
            </p>
          </div>
        ) : (
          <>
            <div className="data-table-wrap">
              <table className="data-table notification-table">
                <thead>
                  <tr>
                    <th scope="col">Notification</th>
                    <th scope="col">Category</th>
                    <th scope="col">Received</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((notification) => (
                    <tr key={notification.id} className={notification.isRead ? '' : 'is-unread'}>
                      <td>
                        <div className="cell-stack">
                          <span className="notification-title">
                            {notification.isRead ? null : (
                              <span className="notification-dot" aria-label="Unread" />
                            )}
                            <strong>{notification.title}</strong>
                          </span>
                          <span className="cell-muted">{notification.body}</span>
                          <span className="cell-muted">{notification.type}</span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={notification.category === 'system' ? 'brand' : 'neutral'}>
                          {categoryLabel(notification.category)}
                        </Badge>
                      </td>
                      <td>{formatDate(notification.createdAt)}</td>
                      <td>
                        <Badge tone={notification.isRead ? 'neutral' : 'brand'}>
                          {notification.isRead ? 'Read' : 'Unread'}
                        </Badge>
                      </td>
                      <td>
                        {notification.isRead ? (
                          <span className="cell-muted">—</span>
                        ) : (
                          <button
                            type="button"
                            className="button button--ghost button--small"
                            onClick={() => void handleMarkOne(notification.id)}
                          >
                            Mark as read
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <p>
                {total} {total === 1 ? 'notification' : 'notifications'} · page {pagination.page} of{' '}
                {Math.max(1, pagination.totalPages)}
              </p>
              <div className="row-actions">
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() =>
                    setQuery({
                      page: Math.max(1, query.page - 1),
                      limit: query.limit,
                      unreadOnly: query.unreadOnly,
                    })
                  }
                  disabled={query.page <= 1}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() =>
                    setQuery({
                      page: query.page + 1,
                      limit: query.limit,
                      unreadOnly: query.unreadOnly,
                    })
                  }
                  disabled={query.page >= pagination.totalPages}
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
