import { env } from './env';

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(
    message: string,
    options: { status?: number; code?: string; details?: unknown; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'API_ERROR';
    this.details = options.details;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  timeoutMs?: number;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface SuccessEnvelope {
  success: true;
  data: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSuccessEnvelope(value: unknown): value is SuccessEnvelope {
  return isRecord(value) && value.success === true && 'data' in value;
}

function extractErrorBody(value: unknown): ApiErrorBody | undefined {
  if (!isRecord(value) || !isRecord(value.error)) {
    return undefined;
  }

  const { code, message, details } = value.error;

  return {
    code: typeof code === 'string' ? code : 'HTTP_ERROR',
    message: typeof message === 'string' ? message : 'The request failed.',
    details,
  };
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Small typed wrapper around fetch.
 *
 * The base URL comes from VITE_API_BASE_URL (public by definition). This layer only
 * shapes requests and errors; API modules are added in later phases.
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(
    baseUrl: string = env.apiBaseUrl,
    fetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init),
  ) {
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }

  get<T>(path: string, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(path: string, body?: unknown, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  put<T>(path: string, body?: unknown, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  patch<T>(path: string, body?: unknown, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  delete<T>(path: string, options: Omit<RequestOptions, 'body'> = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const baseUrl = this.baseUrl.trim();

    if (!baseUrl) {
      throw new ApiError('The API base URL is not configured. Set VITE_API_BASE_URL.', {
        code: 'API_NOT_CONFIGURED',
      });
    }

    const { body, timeoutMs = 10_000, headers, ...rest } = options;
    const requestHeaders = new Headers(headers);

    if (!requestHeaders.has('Accept')) {
      requestHeaders.set('Accept', 'application/json');
    }

    const requestInit: RequestInit = {
      ...rest,
      credentials: rest.credentials ?? 'include',
      headers: requestHeaders,
    };

    if (body !== undefined) {
      if (!requestHeaders.has('Content-Type')) {
        requestHeaders.set('Content-Type', 'application/json');
      }
      requestInit.body = JSON.stringify(body);
    }

    const controller = new AbortController();
    const callerSignal = requestInit.signal;
    const abortRequest = () => controller.abort();

    if (callerSignal) {
      if (callerSignal.aborted) {
        abortRequest();
      } else {
        callerSignal.addEventListener('abort', abortRequest, { once: true });
      }
    }
    requestInit.signal = controller.signal;
    const timeout = setTimeout(abortRequest, timeoutMs);
    const url = `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;

    try {
      const response = await this.fetchImpl(url, requestInit);
      const payload = await readJson(response);

      if (!response.ok) {
        const errorBody = extractErrorBody(payload);
        throw new ApiError(
          errorBody?.message ?? `The request failed with status ${response.status}.`,
          {
            status: response.status,
            code: errorBody?.code ?? 'HTTP_ERROR',
            details: errorBody?.details,
          },
        );
      }

      if (payload === undefined) {
        return undefined as T;
      }

      return isSuccessEnvelope(payload) ? (payload.data as T) : (payload as T);
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        throw new ApiError('The request timed out.', { code: 'TIMEOUT', cause: error });
      }

      throw new ApiError('The network request failed.', { code: 'NETWORK_ERROR', cause: error });
    } finally {
      clearTimeout(timeout);
      callerSignal?.removeEventListener('abort', abortRequest);
    }
  }
}

export const apiClient = new ApiClient();
