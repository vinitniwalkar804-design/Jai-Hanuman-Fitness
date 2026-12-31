import { describe, expect, it, vi } from 'vitest';
import { BrevoMailProvider } from '../../src/services/mail/brevo.js';
import { clearMockOutbox, getMockOutbox, mockMailService } from '../../src/services/mail/mock.js';
import { MailDeliveryError } from '../../src/services/mail/types.js';

describe('mock mail adapter', () => {
  it('records accepted messages for tests without network access', async () => {
    clearMockOutbox();
    const receipt = await mockMailService.send({
      to: 'member@example.com',
      subject: 'Test',
      text: 'Hello',
    });

    expect(receipt.accepted).toBe(true);
    expect(getMockOutbox()).toHaveLength(1);
    expect(getMockOutbox()[0]?.message.to).toBe('member@example.com');
    clearMockOutbox();
  });
});

describe('Brevo mail provider', () => {
  it('posts the transactional payload with the API key', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ messageId: '<brevo-id>' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const provider = new BrevoMailProvider({
      apiKey: 'test-brevo-key',
      apiUrl: 'https://api.brevo.test/v3/smtp/email',
      fromName: 'Jai Hanuman Fitness',
      fromEmail: 'noreply@jaihanuman.test',
      fetchImpl: fetchMock,
    });

    const receipt = await provider.send({
      to: 'member@example.com',
      subject: 'Verify',
      text: 'Code 123456',
    });

    expect(receipt).toEqual({ messageId: '<brevo-id>', accepted: true });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.brevo.test/v3/smtp/email');
    const headers = new Headers(init?.headers);
    expect(headers.get('api-key')).toBe('test-brevo-key');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      to: [{ email: 'member@example.com' }],
      subject: 'Verify',
      textContent: 'Code 123456',
    });
  });

  it('surfaces provider rejections without leaking the API key', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('denied', { status: 401 }));

    const provider = new BrevoMailProvider({
      apiKey: 'secret-key-value',
      apiUrl: 'https://api.brevo.test/v3/smtp/email',
      fromName: 'Jai Hanuman Fitness',
      fromEmail: 'noreply@jaihanuman.test',
      fetchImpl: fetchMock,
    });

    await expect(
      provider.send({ to: 'member@example.com', subject: 'Verify', text: 'Code' }),
    ).rejects.toBeInstanceOf(MailDeliveryError);
    await expect(
      provider.send({ to: 'member@example.com', subject: 'Verify', text: 'Code' }),
    ).rejects.not.toThrow('secret-key-value');
  });

  it('refuses to construct without an API key', () => {
    expect(
      () =>
        new BrevoMailProvider({
          apiKey: '',
          apiUrl: 'https://api.brevo.test/v3/smtp/email',
          fromName: 'Jai Hanuman Fitness',
          fromEmail: 'noreply@jaihanuman.test',
        }),
    ).toThrow(MailDeliveryError);
  });
});
