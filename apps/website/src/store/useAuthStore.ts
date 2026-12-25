import axios from 'axios';
import { create } from 'zustand';
import { API_BASE_URL as BASE_URL } from '../config/api';
import {
  beginCheckoutSessionTransition,
  loadAuthCsrfToken,
  setAuthCsrfToken,
} from '../utils/auth-cookie-client';
import * as checkoutApi from '../utils/checkout-api';
import { showError, showSuccess } from '../utils/toast';

type JsonRecord = Record<string, unknown>;
export interface AuthUser extends JsonRecord {
  id?: string;
  _id?: string;
  email?: string;
  phoneNumber?: string;
  fullName?: string;
}
export interface Address extends JsonRecord {
  id?: string;
  _id?: string;
  isDefault?: boolean;
}
interface AuthPayload extends JsonRecord {
  identifier?: string;
  phoneNumber?: string;
  email?: string;
  fullName?: string;
  otp?: string;
}
interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  authInitialized: boolean;
  loading: boolean;
  error: string | null;
  identifier: string | null;
  pendingFullName: string | null;
  addresses: Address[];
  authHeader: () => { withCredentials: true };
  bootstrapSession: () => Promise<void>;
  register: (payload: AuthPayload) => Promise<ActionResult>;
  login: (payload: AuthPayload) => Promise<ActionResult>;
  verifyOtp: (payload: AuthPayload) => Promise<ActionResult>;
  refreshAccessToken: () => Promise<boolean>;
  getProfile: () => Promise<ActionResult<AuthUser | null>>;
  updateProfile: (payload: JsonRecord) => Promise<ActionResult<AuthUser>>;
  updateProfilePhoto: () => Promise<ActionResult>;
  getAddresses: () => Promise<ActionResult<Address[]>>;
  addAddress: (payload: JsonRecord) => Promise<ActionResult>;
  updateAddress: (id: string, payload: JsonRecord) => Promise<ActionResult>;
  deleteAddress: (id: string) => Promise<ActionResult>;
  setDefaultAddress: (id: string) => Promise<ActionResult>;
  completeCheckoutSession: (checkoutId: string) => Promise<ActionResult<AuthUser>>;
  logout: () => Promise<void>;
}

const AUTH_URL = `${BASE_URL}/auth`;
const ADDRESS_URL = `${BASE_URL}/account/addresses`;
const messageFrom = (error: unknown, fallback: string): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as JsonRecord | undefined;
    const nested = data?.error as JsonRecord | undefined;
    if (typeof nested?.message === 'string') return nested.message;
    if (typeof data?.message === 'string') return data.message;
  }
  return error instanceof Error && error.message ? error.message : fallback;
};
const responseData = (value: unknown): JsonRecord =>
  value && typeof value === 'object' ? (value as JsonRecord) : {};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  authInitialized: false,
  loading: false,
  error: null,
  identifier: null,
  pendingFullName: null,
  addresses: [],
  authHeader: () => ({ withCredentials: true }),

  bootstrapSession: async () => {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    await loadAuthCsrfToken();
    await get().getProfile();
    set({ authInitialized: true });
  },

  register: async (payload) => {
    try {
      set({ loading: true, error: null });
      const identifier = payload.phoneNumber || payload.email || '';
      const res = identifier.includes('@')
        ? await axios.post(`${AUTH_URL}/email/send-otp`, { email: identifier, fullName: payload.fullName })
        : await axios.post(`${AUTH_URL}/phone/send-otp`, {
            phoneNumber: identifier,
            fullName: payload.fullName,
          });
      set({ identifier, pendingFullName: payload.fullName || null });
      showSuccess(res);
      return { success: true };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Register failed');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },

  login: async (payload) => {
    try {
      set({ loading: true, error: null });
      const identifier = payload.identifier || '';
      const res = identifier.includes('@')
        ? await axios.post(`${AUTH_URL}/email/send-otp`, { email: identifier })
        : await axios.post(`${AUTH_URL}/phone/send-otp`, { phoneNumber: identifier });
      set({ identifier, pendingFullName: null });
      showSuccess(res);
      return { success: true };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Login failed');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },

  verifyOtp: async (payload) => {
    try {
      set({ loading: true, error: null });
      const identifier = get().identifier || payload.identifier || '';
      const fullName = payload.fullName || get().pendingFullName;
      const body = { otp: payload.otp, ...(fullName ? { fullName } : {}) };
      const res = identifier.includes('@')
        ? await axios.post(`${AUTH_URL}/email/verify-otp`, { email: identifier, ...body })
        : await axios.post(`${AUTH_URL}/phone/verify-otp`, { phoneNumber: identifier, ...body });
      const data = responseData(res.data);
      const nested = responseData(data.data);
      const user =
        responseData(data.user).id || responseData(nested.user).id
          ? ((data.user || nested.user) as AuthUser)
          : null;
      setAuthCsrfToken(typeof data.csrfToken === 'string' ? data.csrfToken : undefined);
      set({ user, isAuthenticated: Boolean(user), pendingFullName: null });
      showSuccess(res);
      return { success: true };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'OTP verification failed');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },

  refreshAccessToken: async () => {
    try {
      await loadAuthCsrfToken();
      const res = await axios.post(`${AUTH_URL}/refresh`, {}, { withCredentials: true });
      const token = responseData(res.data).csrfToken;
      if (typeof token === 'string') setAuthCsrfToken(token);
      return Boolean(token);
    } catch {
      return false;
    }
  },

  getProfile: async () => {
    try {
      set({ loading: true });
      await loadAuthCsrfToken();
      const res = await axios.get(`${AUTH_URL}/me`, get().authHeader());
      const data = responseData(res.data);
      const user = (data.user || data.data || data) as AuthUser;
      set({ user, isAuthenticated: Boolean(user && Object.keys(user).length) });
      return { success: true, data: user };
    } catch (error) {
      set({ user: null, isAuthenticated: false });
      return { success: false, error: messageFrom(error, 'Unable to load profile') };
    } finally {
      set({ loading: false });
    }
  },

  updateProfile: async (payload) => {
    try {
      set({ loading: true, error: null });
      const body = payload.fullName !== undefined ? { fullName: payload.fullName } : payload;
      const res = await axios.patch(`${AUTH_URL}/me`, body, get().authHeader());
      const data = responseData(res.data);
      const user = (data.user || data.data || data) as AuthUser;
      set({ user, isAuthenticated: true });
      return { success: true, data: user };
    } catch (error) {
      const message = messageFrom(error, 'Update failed');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  updateProfilePhoto: async () => {
    const error = 'Profile photo upload is currently unavailable.';
    set({ error });
    return { success: false, error };
  },

  getAddresses: async () => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(ADDRESS_URL, get().authHeader());
      const data = responseData(res.data).data;
      const addresses = Array.isArray(data) ? (data as Address[]) : [];
      set({ addresses });
      return { success: true, data: addresses };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Failed to fetch addresses');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  addAddress: async (payload) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.post(ADDRESS_URL, payload, get().authHeader());
      await get().getAddresses();
      showSuccess(res);
      return { success: true, data: responseData(res.data).data };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Failed to add address');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  updateAddress: async (id, payload) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.put(`${ADDRESS_URL}/${id}`, payload, get().authHeader());
      await get().getAddresses();
      showSuccess(res);
      return { success: true, data: responseData(res.data).data };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Failed to update address');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  deleteAddress: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.delete(`${ADDRESS_URL}/${id}`, get().authHeader());
      await get().getAddresses();
      showSuccess(res);
      return { success: true };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Failed to delete address');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  setDefaultAddress: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.patch(`${ADDRESS_URL}/${id}/default`, {}, get().authHeader());
      await get().getAddresses();
      showSuccess(res);
      return { success: true };
    } catch (error) {
      showError(error);
      const message = messageFrom(error, 'Failed to set default address');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },

  completeCheckoutSession: async (checkoutId) => {
    let endTransition: (() => void) | undefined;
    try {
      set({ loading: true, error: null });
      endTransition = await beginCheckoutSessionTransition();
      const res = await checkoutApi.completeCheckout(checkoutId);
      const data = responseData(res.data);
      const user = responseData(data.user) as AuthUser;
      const csrfToken = data.csrfToken;
      if (!Object.keys(user).length || typeof csrfToken !== 'string')
        throw new Error('Unable to establish customer session.');
      setAuthCsrfToken(csrfToken);
      if ((await loadAuthCsrfToken(true)) !== csrfToken) {
        setAuthCsrfToken(null);
        throw new Error('Unable to confirm checkout session. Please restart checkout.');
      }
      set({
        user,
        isAuthenticated: true,
        authInitialized: true,
        identifier: null,
        pendingFullName: null,
        error: null,
      });
      return { success: true, data: user };
    } catch (error) {
      const message = messageFrom(error, 'Guest checkout verification failed.');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      endTransition?.();
      set({ loading: false });
    }
  },
  logout: async () => {
    try {
      await axios.post(`${AUTH_URL}/logout`, {}, { withCredentials: true });
    } catch {
      /* preserve local logout even when the network is unavailable */
    } finally {
      setAuthCsrfToken(null);
      set({ user: null, isAuthenticated: false, identifier: null, pendingFullName: null });
    }
  },
}));
