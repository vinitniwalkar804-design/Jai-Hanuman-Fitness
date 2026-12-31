import type { MailMessage, MailReceipt, MailService } from './types.js';

export interface MockMailEvent {
  message: MailMessage;
  sentAt: Date;
}

const outbox: MockMailEvent[] = [];
let sequence = 0;

/**
 * Test/dev mail adapter. It records accepted messages in memory so automated tests can read
 * verification codes and reset links without a network call or real credentials.
 */
export const mockMailService: MailService = {
  mode: 'mock',
  async send(message: MailMessage): Promise<MailReceipt> {
    sequence += 1;
    outbox.push({ message, sentAt: new Date() });

    return { messageId: `mock-${sequence}`, accepted: true };
  },
};

export function getMockOutbox(): readonly MockMailEvent[] {
  return outbox;
}

export function clearMockOutbox(): void {
  outbox.length = 0;
  sequence = 0;
}
