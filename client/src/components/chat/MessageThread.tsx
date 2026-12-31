import { useState, type FormEvent } from 'react';
import { Badge } from '../ui/Badge';
import { getConversationPartner, type ConversationView, type MessageView } from '../../lib/chat';

interface MessageThreadProps {
  conversation: ConversationView | null;
  messages: MessageView[];
  viewerRole: 'member' | 'trainer';
  loading: boolean;
  error: string | null;
  hasOlder: boolean;
  typing: boolean;
  partnerOnline?: boolean;
  connectionState?: 'connecting' | 'connected' | 'disconnected' | 'offline';
  onLoadOlder: () => void;
  onSend: (body: string) => Promise<void>;
  onStartTyping: () => void;
  onStopTyping: () => void;
}

function formatMessageTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

export function MessageThread({
  conversation,
  messages,
  viewerRole,
  loading,
  error,
  hasOlder,
  typing,
  partnerOnline,
  connectionState,
  onLoadOlder,
  onSend,
  onStartTyping,
  onStopTyping,
}: MessageThreadProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const partner = conversation ? getConversationPartner(conversation, viewerRole) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();

    if (!body || sending || !conversation) {
      return;
    }

    setSending(true);

    try {
      await onSend(body);
      setDraft('');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-thread">
      <div className="chat-thread__head">
        <div>
          <h2>{partner?.fullName ?? 'Select a conversation'}</h2>
          {conversation?.branch ? <p className="cell-muted">{conversation.branch.name}</p> : null}
        </div>
        <div className="button-row">
          {partnerOnline === undefined ? null : (
            <Badge tone={partnerOnline ? 'success' : 'neutral'}>
              {partnerOnline ? 'Online' : 'Offline'}
            </Badge>
          )}
          {conversation?.status === 'archived' ? (
            <Badge tone="warning">Archived · read only</Badge>
          ) : null}
          {connectionState === 'disconnected' ? (
            <Badge tone="warning">Live updates paused</Badge>
          ) : null}
        </div>
      </div>

      <div className="chat-thread__body" aria-live="polite">
        {hasOlder ? (
          <button
            type="button"
            className="button button--ghost button--small chat-thread__older"
            onClick={onLoadOlder}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Load older messages'}
          </button>
        ) : null}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        {!conversation ? (
          <p className="cell-muted">Choose a conversation to read and send messages.</p>
        ) : loading && messages.length === 0 ? (
          <p className="cell-muted">Loading messages...</p>
        ) : messages.length === 0 ? (
          <p className="cell-muted">No messages yet. Say hello.</p>
        ) : (
          <ul className="chat-messages">
            {messages.map((message) => {
              const isMine = message.sender.role === viewerRole;
              const isPending = message.id.startsWith('optimistic:');
              const readAt = isMine
                ? viewerRole === 'member'
                  ? message.readByTrainerAt
                  : message.readByMemberAt
                : null;

              return (
                <li
                  key={message.id}
                  className={`chat-message${isMine ? ' chat-message--mine' : ''}`}
                >
                  <div className="chat-message__meta">
                    <strong>{isMine ? 'You' : message.sender.fullName}</strong>
                    <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                  </div>
                  <p className="chat-message__body">{message.body}</p>
                  {isPending ? <Badge tone="warning">Sending...</Badge> : null}
                  {!isPending && readAt ? (
                    <span className="chat-message__receipt">Read {formatMessageTime(readAt)}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {typing ? (
          <p className="chat-typing" role="status">
            {partner?.fullName ?? 'They'} is typing...
          </p>
        ) : null}
      </div>

      <form className="chat-composer" onSubmit={(event) => void handleSubmit(event)}>
        <label className="visually-hidden" htmlFor="chat-message-input">
          Message
        </label>
        <input
          id="chat-message-input"
          type="text"
          value={draft}
          placeholder="Write a message"
          autoComplete="off"
          disabled={!conversation || conversation.status === 'archived'}
          onChange={(event) => {
            setDraft(event.target.value);
            onStartTyping();
          }}
          onBlur={onStopTyping}
        />
        <button
          type="submit"
          className="button button--primary"
          disabled={!conversation || conversation.status === 'archived' || !draft.trim() || sending}
        >
          {sending ? 'Sending...' : conversation?.status === 'archived' ? 'Read only' : 'Send'}
        </button>
      </form>
    </div>
  );
}
