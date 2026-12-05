/**
 * Shared HTTP transport for messaging providers.
 * Never log request URLs, headers, credentials or payloads.
 */

export interface HttpResponse {
  status: number;
  body: unknown;
}

export interface HttpClient {
  get(
    url: string,
    params: Record<string, string>,
    timeoutMs: number
  ): Promise<HttpResponse>;
}

export interface JsonHttpClient extends HttpClient {
  post(
    url: string,
    headers: Record<string, string>,
    payload: unknown,
    timeoutMs: number
  ): Promise<HttpResponse>;
}

export class HttpRequestError extends Error {
  constructor(
    public readonly code: 'TIMEOUT' | 'NETWORK_ERROR'
  ) {
    super(code);
    this.name = 'HttpRequestError';
  }
}

async function request(
  target: string | URL,
  options: RequestInit,
  timeoutMs: number
): Promise<HttpResponse> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const res = await fetch(target, {
      ...options,
      signal: controller.signal,
      redirect: 'error',
    });

    const text = await res.text();
    let body: unknown = text.slice(0, 2000);

    try {
      body = JSON.parse(text);
    } catch {
      /* Keep truncated non-JSON response. */
    }

    return { status: res.status, body };
  } catch (err) {
    const aborted =
      err instanceof Error && err.name === 'AbortError';

    throw new HttpRequestError(
      aborted ? 'TIMEOUT' : 'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }
}

export const fetchHttpClient: JsonHttpClient = {
  async get(url, params, timeoutMs) {
    const target = new URL(url);

    for (const [k, v] of Object.entries(params)) {
      target.searchParams.set(k, v);
    }

    return request(
      target,
      { method: 'GET' },
      timeoutMs
    );
  },

  async post(url, headers, payload, timeoutMs) {
    return request(
      url,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      timeoutMs
    );
  },
};

export function httpFailureCode(err: unknown): string {
  return err instanceof HttpRequestError
    ? err.code
    : 'NETWORK_ERROR';
}
