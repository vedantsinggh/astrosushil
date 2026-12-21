import axios from 'axios';

import { API_BASE_URL as BASE_URL } from "../config/api";

const AUTH_URL = `${BASE_URL}/auth`;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

let csrfToken = null;
let csrfVersion = 0;
let sessionGeneration = 0;
let csrfLoadInFlight = null;
let refreshInFlight = null;
let checkoutTransition = false;

function updateCsrfToken(token) {
  csrfVersion++;
  csrfToken = token || null;
  csrfLoadInFlight = null;
}

export function setAuthCsrfToken(token) {
  sessionGeneration++;
  updateCsrfToken(token);
}

function isGuestCheckoutEndpoint(url = '') {
  return /\/checkout\/(?:start|cart-quote|send-otp|send-auto-otp|verify-otp|verify-auto-otp|complete)$/.test(
    url.split('?')[0]
  );
}

export async function loadAuthCsrfToken(force = false) {
  if (csrfToken && !force) return csrfToken;

  if (csrfLoadInFlight) return csrfLoadInFlight;

  const version = csrfVersion;

  const pending = axios
    .post(`${AUTH_URL}/csrf`, {}, { withCredentials: true })
    .then(response => {
      if (csrfVersion === version) {
        updateCsrfToken(response.data?.csrfToken);
      }

      return csrfToken;
    })
    .catch(() => {
      if (csrfVersion === version) {
        updateCsrfToken(null);
      }

      return csrfToken;
    })
    .finally(() => {
      if (csrfLoadInFlight === pending) {
        csrfLoadInFlight = null;
      }
    });

  csrfLoadInFlight = pending;

  return pending;
}

export async function beginCheckoutSessionTransition() {
  if (checkoutTransition) {
    throw new Error('Checkout verification already in progress.');
  }

  checkoutTransition = true;
  sessionGeneration++;

  try {
    if (refreshInFlight) {
      await refreshInFlight;
    }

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

axios.interceptors.request.use(async request => {
  const method = (request.method || 'GET').toUpperCase();
  const generation = sessionGeneration;

  request._cookieAuthGeneration = generation;

  if (
    !SAFE_METHODS.has(method) &&
    !isGuestCheckoutEndpoint(request.url || '') &&
    !/\/auth\/csrf$/.test((request.url || '').split('?')[0])
  ) {
    if (checkoutTransition) {
      throw new axios.CanceledError(
        'Checkout sign-in in progress. Please retry.'
      );
    }

    await loadAuthCsrfToken();

    if (generation !== sessionGeneration) {
      throw new axios.CanceledError(
        'Customer session changed. Please retry.'
      );
    }

    if (csrfToken) {
      request.headers.set('X-CSRF-Token', csrfToken);
    }
  }

  return request;
});

axios.interceptors.response.use(
  response => response,
  async error => {
    const request = error.config;
    const url = request?.url || '';

    const isAuthEndpoint =
      /\/auth\/(?:csrf|refresh|phone\/verify-otp|email\/verify-otp)$/.test(url);

    if (
      !request ||
      checkoutTransition ||
      isGuestCheckoutEndpoint(url) ||
      request._cookieAuthGeneration !== sessionGeneration
    ) {
      return Promise.reject(error);
    }

    const message =
      error.response?.data?.error?.message ||
      error.response?.data?.message;

    if (
      error.response?.status === 403 &&
      message === 'Invalid or missing CSRF token' &&
      !isAuthEndpoint
    ) {
      // Synchronize the token for a later user-initiated request.
      // Never automatically replay a payment mutation here.
      await loadAuthCsrfToken(true);
      return Promise.reject(error);
    }

    if (
      error.response?.status !== 401 ||
      request._cookieAuthRetried ||
      isAuthEndpoint
    ) {
      return Promise.reject(error);
    }

    request._cookieAuthRetried = true;

    const generation = sessionGeneration;

    await loadAuthCsrfToken();

    if (
      !csrfToken ||
      checkoutTransition ||
      generation !== sessionGeneration
    ) {
      return Promise.reject(error);
    }

    refreshInFlight ||= axios
      .post(`${AUTH_URL}/refresh`, {}, {
        withCredentials: true,
        headers: { 'X-CSRF-Token': csrfToken },
      })
      .then(response => {
        if (generation !== sessionGeneration) return false;

        updateCsrfToken(response.data?.csrfToken);
        return Boolean(csrfToken);
      })
      .catch(() => {
        if (generation === sessionGeneration) {
          updateCsrfToken(null);
        }
        return false;
      })
      .finally(() => {
        refreshInFlight = null;
      });

    if (!(await refreshInFlight)) {
      return Promise.reject(error);
    }

    if (
      checkoutTransition ||
      generation !== sessionGeneration
    ) {
      return Promise.reject(error);
    }

    return axios(request);
  },
);
