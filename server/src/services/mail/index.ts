import { env } from '../../config/env.js';
import { BrevoMailProvider } from './brevo.js';
import { mockMailService } from './mock.js';
import type { MailService } from './types.js';

let cached: MailService | undefined;

/** Returns the configured mail adapter. Tests use the in-memory mock adapter. */
export function getMailService(): MailService {
  cached ??=
    env.MAIL_MODE === 'brevo'
      ? new BrevoMailProvider({
          apiKey: env.BREVO_API_KEY,
          apiUrl: env.BREVO_API_URL,
          fromName: env.MAIL_FROM_NAME,
          fromEmail: env.MAIL_FROM_EMAIL,
        })
      : mockMailService;

  return cached;
}

export function resetMailService(): void {
  cached = undefined;
}

/** Test-only injection point for a rejecting or recording mail provider. */
export function setMailService(service: MailService): void {
  cached = service;
}

export { mockMailService, clearMockOutbox, getMockOutbox } from './mock.js';
export {
  MailDeliveryError,
  type MailMessage,
  type MailReceipt,
  type MailService,
} from './types.js';
