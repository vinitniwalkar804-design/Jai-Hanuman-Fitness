import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '../components/ui/ErrorState';
import { PageHeader } from '../components/ui/PageHeader';
import { ConversationList } from '../components/chat/ConversationList';
import { MessageThread } from '../components/chat/MessageThread';
import { useAuth } from '../lib/AuthContext';
import { useChat } from '../lib/ChatContext';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function MessagesPage() {
  useDocumentTitle('Messages');
  const { user } = useAuth();
  const navigate = useNavigate();
  const { conversationId } = useParams<{ conversationId: string }>();
  const {
    enabled,
    conversations,
    conversationsLoading,
    conversationsError,
    hasMoreConversations,
    reloadConversations,
    loadMoreConversations,
    activeConversationId,
    setActiveConversationId,
    messages,
    messagesLoading,
    messagesError,
    hasMoreMessages,
    loadOlderMessages,
    sendError,
    clearSendError,
    sendMessage,
    markRead,
    startTyping,
    stopTyping,
    typingByConversation,
    presenceByConversation,
    connectionState,
    socketNotice,
    reconnect,
  } = useChat();

  const viewerRole = user?.role === 'trainer' ? 'trainer' : 'member';
  const activeConversation =
    conversations.find((conversation) => conversation.id === activeConversationId) ?? null;
  const partnerId = activeConversation
    ? activeConversation.memberUserId === user?.id
      ? activeConversation.trainerUserId
      : activeConversation.memberUserId
    : null;
  const typing =
    activeConversationId && partnerId
      ? (typingByConversation[activeConversationId]?.[partnerId] ?? false)
      : false;
  const partnerOnline =
    activeConversationId && partnerId
      ? (presenceByConversation[activeConversationId]?.[partnerId] ?? false)
      : false;

  useEffect(() => {
    if (conversationId && conversationId !== activeConversationId) {
      setActiveConversationId(conversationId);
    }
  }, [activeConversationId, conversationId, setActiveConversationId]);

  useEffect(() => {
    if (!conversationId && activeConversationId) {
      navigate(`/messages/${activeConversationId}`, { replace: true });
    }
  }, [activeConversationId, conversationId, navigate]);

  useEffect(() => {
    if (activeConversationId && enabled) {
      void markRead(activeConversationId);
    }
  }, [activeConversationId, enabled, markRead]);

  return (
    <>
      <PageHeader
        eyebrow="Support"
        title="Messages"
        lede="Private, assignment-based conversations with your trainer or assigned members."
      />
      <div className="container page-section">
        {!enabled ? (
          <ErrorState
            title="Messaging unavailable"
            message="Messages are available to members and trainers with an active assignment."
          />
        ) : null}
        {socketNotice ? <ErrorState title="Live update issue" message={socketNotice} /> : null}
        {sendError ? (
          <ErrorState
            title="Message not sent"
            message={sendError}
            actionLabel="Dismiss"
            onAction={clearSendError}
          />
        ) : null}
        <div className={`connection-note connection-note--${connectionState}`}>
          <span>
            {connectionState === 'connected'
              ? 'Live updates connected.'
              : connectionState === 'offline'
                ? 'You appear to be offline. Live updates are paused.'
                : connectionState === 'disconnected'
                  ? 'Live updates are unavailable. Messages can still be sent, but delivery may be delayed.'
                  : 'Connecting to live updates…'}
          </span>
          {connectionState === 'disconnected' ? (
            <button type="button" className="button button--ghost" onClick={reconnect}>
              Retry live updates
            </button>
          ) : null}
        </div>

        {conversationsError ? (
          <ErrorState
            title="Conversations unavailable"
            message={conversationsError}
            onAction={reloadConversations}
          />
        ) : null}

        <div className="chat-grid">
          <ConversationList
            conversations={conversations}
            activeId={activeConversationId}
            viewerRole={viewerRole}
            hasMore={hasMoreConversations}
            loading={conversationsLoading}
            onSelect={(id) => navigate(`/messages/${id}`)}
            onLoadMore={loadMoreConversations}
          />
          <MessageThread
            conversation={activeConversation}
            messages={messages}
            viewerRole={viewerRole}
            loading={messagesLoading}
            error={messagesError}
            hasOlder={hasMoreMessages}
            typing={typing}
            partnerOnline={activeConversation ? partnerOnline : undefined}
            connectionState={connectionState}
            onLoadOlder={loadOlderMessages}
            onSend={(body) => sendMessage(activeConversationId ?? '', body)}
            onStartTyping={() => {
              if (activeConversationId) startTyping(activeConversationId);
            }}
            onStopTyping={() => {
              if (activeConversationId) stopTyping(activeConversationId);
            }}
          />
        </div>
      </div>
    </>
  );
}
