export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailReceipt {
  messageId: string;
  accepted: boolean;
}

export interface MailService {
  readonly mode: 'mock' | 'brevo';
  send(message: MailMessage): Promise<MailReceipt>;
}

export class MailDeliveryError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'MailDeliveryError';
  }
}
