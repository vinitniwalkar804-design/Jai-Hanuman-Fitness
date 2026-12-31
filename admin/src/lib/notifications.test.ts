import { describe, expect, it } from 'vitest';
import { isAdminNotification, type NotificationView } from './notifications';

function notification(overrides: Partial<NotificationView> = {}): NotificationView {
  return {
    id: 'notification-1',
    type: 'training.session_confirmed',
    category: 'training',
    title: 'Session confirmed',
    body: 'Your session has been confirmed.',
    actionUrl: '/training/schedule',
    entityType: 'trainingsession',
    entityId: 'session-1',
    metadata: {},
    isRead: false,
    readAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('admin notification visibility', () => {
  it('allows system and training notifications', () => {
    expect(isAdminNotification(notification())).toBe(true);
    expect(isAdminNotification(notification({ category: 'system', actionUrl: null }))).toBe(true);
  });

  it('hides chat notifications by category, type, entity, and route', () => {
    expect(isAdminNotification(notification({ category: 'chat' }))).toBe(false);
    expect(isAdminNotification(notification({ type: 'chat.message' }))).toBe(false);
    expect(isAdminNotification(notification({ entityType: 'conversation' }))).toBe(false);
    expect(isAdminNotification(notification({ actionUrl: '/messages/conv-1' }))).toBe(false);
  });
});
