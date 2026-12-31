import { PageHeader } from '../components/ui/PageHeader';
import { Badge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { useNotifications } from '../lib/NotificationContext';
import { useDocumentTitle } from '../lib/useDocumentTitle';

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const {
    notifications,
    unreadCount,
    loading,
    error,
    hasMore,
    unreadOnly,
    connectionState,
    socketNotice,
    reconnect,
    setUnreadOnly,
    reload,
    loadMore,
    markRead,
    markAllRead,
  } = useNotifications();

  return (
    <>
      <PageHeader
        eyebrow="Updates"
        title="Notifications"
        lede="Chat, training, membership, and account updates in one place."
        actions={
          <Badge tone={connectionState === 'connected' ? 'success' : 'warning'}>
            {unreadCount} unread · {connectionState}
          </Badge>
        }
      />
      <div className="container page-section">
        {socketNotice ? (
          <ErrorState
            title="Live update issue"
            message={socketNotice}
            actionLabel="Retry live updates"
            onAction={reconnect}
          />
        ) : null}
        <div className="notification-toolbar">
          <div className="segmented" role="group" aria-label="Notification filter">
            <button
              type="button"
              className={!unreadOnly ? 'is-active' : ''}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </button>
            <button
              type="button"
              className={unreadOnly ? 'is-active' : ''}
              onClick={() => setUnreadOnly(true)}
            >
              Unread
            </button>
          </div>
          <div className="notification-actions">
            <button type="button" className="button button--ghost button--small" onClick={reload}>
              Refresh
            </button>
            <button
              type="button"
              className="button button--primary button--small"
              onClick={() => void markAllRead()}
              disabled={unreadCount === 0}
            >
              Mark all read
            </button>
          </div>
        </div>

        {loading && notifications.length === 0 ? (
          <LoadingState label="Loading notifications" />
        ) : null}
        {error ? (
          <ErrorState title="Notifications unavailable" message={error} onAction={reload} />
        ) : null}
        {!loading && !error && notifications.length === 0 ? (
          <p className="empty-note">You’re all caught up.</p>
        ) : null}

        <ul className="notification-list">
          {notifications.map((notification) => (
            <li
              key={notification.id}
              className={`notification-item${notification.isRead ? '' : ' is-unread'}`}
            >
              <div>
                <div className="notification-item__top">
                  <h2>{notification.title}</h2>
                  <Badge tone={notification.category === 'chat' ? 'brand' : 'neutral'}>
                    {notification.category}
                  </Badge>
                </div>
                <p>{notification.body}</p>
                <time dateTime={notification.createdAt}>{formatTime(notification.createdAt)}</time>
              </div>
              <div className="notification-item__actions">
                {!notification.isRead ? (
                  <button
                    type="button"
                    className="button button--ghost button--small"
                    onClick={() => void markRead(notification.id)}
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {hasMore ? (
          <button
            type="button"
            className="button button--ghost"
            onClick={loadMore}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Load more'}
          </button>
        ) : null}
      </div>
    </>
  );
}
