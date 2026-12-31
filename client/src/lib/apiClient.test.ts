import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, type FetchLike } from './apiClient';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

function createClient(fetchImpl: FetchLike, baseUrl = 'http://localhost:5000/api/v1') {
  return new ApiClient(baseUrl, fetchImpl);
}

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

function abortingFetch(onSignal: (signal: AbortSignal) => void): FetchLike {
  return (_input, init) => {
    const signal = init?.signal;
    if (!signal) throw new Error('Missing abort signal');

    onSignal(signal);
    return new Promise<Response>((_resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      signal.addEventListener('abort', () => reject(abortError()), { once: true });
    });
  };
}

describe('ApiClient', () => {
  it('unwraps a successful response envelope', async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValue(jsonResponse({ success: true, data: { status: 'ok' } }));
    const client = createClient(fetchMock);

    const result = await client.get<{ status: string }>('/health');

    expect(result).toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5000/api/v1/health',
      expect.objectContaining({ method: 'GET' }),
    );
    const requestInit = fetchMock.mock.calls[0]?.[1];
    const headers = new Headers(requestInit?.headers);
    expect(headers.get('Accept')).toBe('application/json');
  });

  it('serialises JSON bodies and sets the content type', async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValue(jsonResponse({ success: true, data: { id: '1' } }, { status: 201 }));
    const client = createClient(fetchMock);

    await client.post('/members', { name: 'Test' });

    const requestInit = fetchMock.mock.calls[0]?.[1];
    expect(requestInit?.body).toBe(JSON.stringify({ name: 'Test' }));
    expect(new Headers(requestInit?.headers).get('Content-Type')).toBe('application/json');
  });

  it('maps error envelopes to ApiError with status and code', async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValue(
        jsonResponse(
          { success: false, error: { code: 'VALIDATION_ERROR', message: 'Plan is required.' } },
          { status: 400 },
        ),
      );
    const client = createClient(fetchMock);

    const request = client.get('/members');

    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Plan is required.',
    });
  });

  it('fails with a configuration error when the base URL is empty', async () => {
    const fetchMock = vi.fn<FetchLike>();
    const client = createClient(fetchMock, '');

    await expect(client.get('/health')).rejects.toMatchObject({ code: 'API_NOT_CONFIGURED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('converts network failures into a typed error', async () => {
    const fetchMock = vi.fn<FetchLike>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createClient(fetchMock);

    await expect(client.get('/health')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });

  it('aborts the request when the caller signal aborts', async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<FetchLike>(
      abortingFetch((signal) => {
        requestSignal = signal;
      }),
    );
    const client = createClient(fetchMock);
    const caller = new AbortController();

    const request = client.get('/health', { signal: caller.signal });
    caller.abort();

    await expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(requestSignal?.aborted).toBe(true);
  });

  it('still applies the timeout when the caller supplies a signal', async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<FetchLike>(
      abortingFetch((signal) => {
        requestSignal = signal;
      }),
    );
    const client = createClient(fetchMock);
    const caller = new AbortController();

    const request = client.get('/health', { signal: caller.signal, timeoutMs: 10 });

    await expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(requestSignal?.aborted).toBe(true);
  });
});
