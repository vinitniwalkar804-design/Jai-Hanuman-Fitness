import {
  MailDeliveryError,
  type MailMessage,
  type MailReceipt,
  type MailService,
} from './types.js';

interface BrevoMailProviderOptions {
  apiKey: string;
  apiUrl: string;
  fromName: string;
  fromEmail: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface BrevoResponseBody {
  messageId?: unknown;
}

/** Brevo transactional-email provider (HTTP API, no SDK dependency). */
export class BrevoMailProvider implements MailService {
  readonly mode = 'brevo' as const;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: BrevoMailProviderOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new MailDeliveryError('BREVO_API_KEY is not configured.', 'brevo');
    }

    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  async send(message: MailMessage): Promise<MailReceipt> {
    let response: Response;

    try {
      response = await this.fetchImpl(this.options.apiUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'api-key': this.options.apiKey,
        },
        body: JSON.stringify({
          sender: {
            name: this.options.fromName,
            email: this.options.fromEmail,
          },
          to: [{ email: message.to }],
          subject: message.subject,
          textContent: message.text,
          ...(message.html ? { htmlContent: message.html } : {}),
        }),
      });
    } catch (error) {
      throw new MailDeliveryError(
        `Brevo request failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        'brevo',
      );
    }

    if (!response.ok) {
      throw new MailDeliveryError(
        `Brevo rejected the message with status ${response.status}.`,
        'brevo',
        response.status,
      );
    }

    let body: BrevoResponseBody | undefined;

    try {
      body = (await response.json()) as BrevoResponseBody;
    } catch {
      body = undefined;
    }

    const messageId = typeof body?.messageId === 'string' ? body.messageId : 'accepted';

    return { messageId, accepted: true };
  }
}
