import { Badge } from '../ui/Badge';
import { LoadingState } from '../ui/LoadingState';
import { getConversationPartner, type ConversationView } from '../../lib/chat';

interface ConversationListProps {
  conversations: ConversationView[];
  activeId: string | null;
  viewerRole: 'member' | 'trainer';
  hasMore: boolean;
  loading: boolean;
  onSelect: (id: string) => void;
  onLoadMore: () => void;
}

function formatListTime(value: string | null): string {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

export function ConversationList({
  conversations,
  activeId,
  viewerRole,
  hasMore,
  loading,
  onSelect,
  onLoadMore,
}: ConversationListProps) {
  return (
    <div className="chat-conversations">
      <h2>Conversations</h2>
      {loading && conversations.length === 0 ? (
        <LoadingState label="Loading conversations" />
      ) : conversations.length === 0 ? (
        <p className="cell-muted">No conversations yet.</p>
      ) : (
        <ul className="chat-conversations__list">
          {conversations.map((conversation) => {
            const partner = getConversationPartner(conversation, viewerRole);
            const isActive = conversation.id === activeId;

            return (
              <li key={conversation.id}>
                <button
                  type="button"
                  className={`chat-conversation${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => onSelect(conversation.id)}
                >
                  <span className="chat-conversation__top">
                    <strong>{partner.fullName}</strong>
                    {conversation.unreadCount > 0 ? (
                      <Badge tone="brand">{conversation.unreadCount} new</Badge>
                    ) : null}
                  </span>
                  <span className="chat-conversation__preview">
                    {conversation.lastMessagePreview ?? 'No messages yet'}
                  </span>
                  <span className="chat-conversation__meta">
                    {conversation.branch?.name ?? 'No branch'}
                    {conversation.lastMessageAt
                      ? ` · ${formatListTime(conversation.lastMessageAt)}`
                      : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore ? (
        <button
          type="button"
          className="button button--ghost button--small"
          onClick={onLoadMore}
          disabled={loading}
        >
          {loading ? 'Loading...' : 'Load more conversations'}
        </button>
      ) : null}
    </div>
  );
}
