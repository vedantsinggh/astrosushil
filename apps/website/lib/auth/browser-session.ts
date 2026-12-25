'use client';

import { privateRequestInit } from '../security/request-policy';

let csrfToken: string | null = null;
let csrfRequest: Promise<string | null> | null = null;

const apiBase = () => (process.env.NEXT_PUBLIC_API_URL || '/api/v1').replace(/\/+$/, '');

export function setBrowserCsrfToken(token: string | null): void {
  csrfToken = token;
}

export async function loadBrowserCsrfToken(force = false): Promise<string | null> {
  if (csrfToken && !force) return csrfToken;
  if (csrfRequest) return csrfRequest;

  csrfRequest = fetch(`${apiBase()}/auth/csrf`, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const body = (await response.json()) as { csrfToken?: string };
      csrfToken = body.csrfToken || null;
      return csrfToken;
    })
    .catch(() => null)
    .finally(() => {
      csrfRequest = null;
    });

  return csrfRequest;
}

export async function browserSessionFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  headers.set('Accept', headers.get('Accept') || 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = await loadBrowserCsrfToken();
    if (token) headers.set('x-csrf-token', token);
  }
  return fetch(input, privateRequestInit({ ...init, headers }));
}
