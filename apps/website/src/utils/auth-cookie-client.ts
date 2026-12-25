import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { API_BASE_URL as BASE_URL } from '../config/api';

const AUTH_URL = `${BASE_URL}/auth`;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

type ApiErrorBody = { error?: { message?: string }; message?: string };
type AuthRequestConfig = InternalAxiosRequestConfig & {
  _cookieAuthGeneration?: number;
  _cookieAuthRetried?: boolean;
};

let csrfToken: string | null = null;
let csrfVersion = 0;
let sessionGeneration = 0;
let csrfLoadInFlight: Promise<string | null> | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let checkoutTransition = false;

function updateCsrfToken(token: string | null | undefined): void {
  csrfVersion += 1;
  csrfToken = token || null;
  csrfLoadInFlight = null;
}

export function setAuthCsrfToken(token: string | null | undefined): void {
  sessionGeneration += 1;
  updateCsrfToken(token);
}

function isGuestCheckoutEndpoint(url = ''): boolean {
  return /\/checkout\/(?:start|cart-quote|send-otp|send-auto-otp|verify-otp|verify-auto-otp|complete)$/.test(
    url.split('?')[0],
  );
}

export async function loadAuthCsrfToken(force = false): Promise<string | null> {
  if (csrfToken && !force) return csrfToken;
  if (csrfLoadInFlight) return csrfLoadInFlight;
  const version = csrfVersion;
  const pending = axios
    .post<{ csrfToken?: string }>(`${AUTH_URL}/csrf`, {}, { withCredentials: true })
    .then((response) => {
      if (csrfVersion === version) updateCsrfToken(response.data?.csrfToken);
      return csrfToken;
    })
    .catch(() => {
      if (csrfVersion === version) updateCsrfToken(null);
      return csrfToken;
    })
    .finally(() => {
      if (csrfLoadInFlight === pending) csrfLoadInFlight = null;
    });
  csrfLoadInFlight = pending;
  return pending;
}

export async function beginCheckoutSessionTransition(): Promise<() => void> {
  if (checkoutTransition) throw new Error('Checkout verification already in progress.');
  checkoutTransition = true;
  sessionGeneration += 1;
  try {
    if (refreshInFlight) await refreshInFlight;
    updateCsrfToken(null);
    return () => {
      checkoutTransition = false;
    };
  } catch (error) {
    checkoutTransition = false;
    throw error;
  }
}

axios.defaults.withCredentials = true;

axios.interceptors.request.use(async (request) => {
  const config = request as AuthRequestConfig;
  const method = (config.method || 'GET').toUpperCase();
  const generation = sessionGeneration;
  config._cookieAuthGeneration = generation;
  const url = config.url || '';

  if (
    !SAFE_METHODS.has(method) &&
    !isGuestCheckoutEndpoint(url) &&
    !/\/auth\/csrf$/.test(url.split('?')[0])
  ) {
    if (checkoutTransition) throw new axios.CanceledError('Checkout sign-in in progress. Please retry.');
    await loadAuthCsrfToken();
    if (generation !== sessionGeneration)
      throw new axios.CanceledError('Customer session changed. Please retry.');
    if (csrfToken) config.headers.set('X-CSRF-Token', csrfToken);
  }
  return config;
});

axios.interceptors.response.use(
  (response) => response,
  async (rawError: AxiosError<ApiErrorBody>) => {
    const error = rawError;
    const request = error.config as AuthRequestConfig | undefined;
    const url = request?.url || '';
    const isAuthEndpoint = /\/auth\/(?:csrf|refresh|phone\/verify-otp|email\/verify-otp)$/.test(url);

    if (
      !request ||
      checkoutTransition ||
      isGuestCheckoutEndpoint(url) ||
      request._cookieAuthGeneration !== sessionGeneration
    )
      return Promise.reject(error);
    const message = error.response?.data?.error?.message || error.response?.data?.message;

    if (error.response?.status === 403 && message === 'Invalid or missing CSRF token' && !isAuthEndpoint) {
      await loadAuthCsrfToken(true);
      return Promise.reject(error);
    }
    if (error.response?.status !== 401 || request._cookieAuthRetried || isAuthEndpoint)
      return Promise.reject(error);

    request._cookieAuthRetried = true;
    const generation = sessionGeneration;
    await loadAuthCsrfToken();
    if (!csrfToken || checkoutTransition || generation !== sessionGeneration) return Promise.reject(error);

    refreshInFlight ||= axios
      .post<{ csrfToken?: string }>(
        `${AUTH_URL}/refresh`,
        {},
        {
          withCredentials: true,
          headers: { 'X-CSRF-Token': csrfToken },
        },
      )
      .then((response) => {
        if (generation !== sessionGeneration) return false;
        updateCsrfToken(response.data?.csrfToken);
        return Boolean(csrfToken);
      })
      .catch(() => {
        if (generation === sessionGeneration) updateCsrfToken(null);
        return false;
      })
      .finally(() => {
        refreshInFlight = null;
      });

    if (!(await refreshInFlight) || checkoutTransition || generation !== sessionGeneration)
      return Promise.reject(error);
    return axios(request);
  },
);
