import { create } from 'zustand';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

type JsonRecord = Record<string, unknown>;
type Pagination = { page: number; limit: number; total: number; totalPages: number };
type WebinarState = {
  webinars: JsonRecord[];
  pagination: Pagination;
  seriesList: JsonRecord[];
  myWebinars: JsonRecord[];
  loading: boolean;
  error: string | null;
  fetchPublicWebinars: (params?: JsonRecord) => Promise<JsonRecord | null>;
  fetchPublicSeries: (params?: JsonRecord) => Promise<JsonRecord[]>;
  fetchWebinarDetail: (idOrSlug: string, isAuthenticated?: boolean) => Promise<JsonRecord | null>;
  fetchSeriesDetail: (idOrSlug: string) => Promise<JsonRecord | null>;
  fetchMyWebinars: (params?: JsonRecord) => Promise<JsonRecord | null>;
  requestJoinLink: (idOrSlug: string) => Promise<JsonRecord | null>;
  requestRecordingAccess: (idOrSlug: string, recordingId?: string) => Promise<JsonRecord | null>;
  initiateWebinarPurchase: (idOrSlug: string, idempotencyKey?: string) => Promise<JsonRecord | null>;
  verifyWebinarPayment: (payload: JsonRecord) => Promise<unknown>;
};
const BASE_URL = API_BASE_URL;
const defaultPagination = (limit: number): Pagination => ({ page: 1, limit, total: 0, totalPages: 1 });

export const useWebinarStore = create<WebinarState>((set) => ({
  webinars: [],
  pagination: defaultPagination(12),
  seriesList: [],
  myWebinars: [],
  loading: false,
  error: null,
  fetchPublicWebinars: async (params = {}) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${BASE_URL}/webinars`, { params });
      const data = (response.data?.data || { items: [], pagination: defaultPagination(12) }) as {
        items?: unknown;
        pagination?: Pagination;
      };
      const items = Array.isArray(data.items)
        ? data.items.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
        : [];
      const pagination = data.pagination || defaultPagination(12);
      set({ webinars: items, pagination, loading: false });
      return { items, pagination };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load webinars';
      set({ error: message, loading: false });
      return null;
    }
  },
  fetchPublicSeries: async (params = {}) => {
    try {
      const response = await axios.get(`${BASE_URL}/webinar-series`, { params });
      const items = Array.isArray(response.data?.data?.items)
        ? response.data.data.items.filter((item: unknown): item is JsonRecord =>
            Boolean(item && typeof item === 'object'),
          )
        : [];
      set({ seriesList: items });
      return items;
    } catch {
      return [];
    }
  },
  fetchWebinarDetail: async (idOrSlug, isAuthenticated = false) => {
    const path = isAuthenticated
      ? `/users/me/webinars/${encodeURIComponent(idOrSlug)}`
      : `/webinars/${encodeURIComponent(idOrSlug)}`;
    const response = await axios.get(`${BASE_URL}${path}`);
    return (response.data?.data?.webinar || null) as JsonRecord | null;
  },
  fetchSeriesDetail: async (idOrSlug) => {
    const response = await axios.get(`${BASE_URL}/webinar-series/${encodeURIComponent(idOrSlug)}`);
    return (response.data?.data?.series || null) as JsonRecord | null;
  },
  fetchMyWebinars: async (params = {}) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${BASE_URL}/users/me/webinars`, { params });
      const data = (response.data?.data || { items: [], pagination: defaultPagination(20) }) as {
        items?: unknown;
        pagination?: Pagination;
      };
      const items = Array.isArray(data.items)
        ? data.items.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
        : [];
      set({ myWebinars: items, loading: false });
      return { items, pagination: data.pagination || defaultPagination(20) };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load your webinars';
      set({ error: message, loading: false });
      return null;
    }
  },
  requestJoinLink: async (idOrSlug) => {
    const response = await axios.get(`${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/join`);
    return (response.data?.data || null) as JsonRecord | null;
  },
  requestRecordingAccess: async (idOrSlug, recordingId) => {
    const response = await axios.get(`${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/recording`, {
      params: recordingId ? { recordingId } : undefined,
    });
    return (response.data?.data || null) as JsonRecord | null;
  },
  initiateWebinarPurchase: async (idOrSlug, idempotencyKey) => {
    const response = await axios.post(
      `${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/purchase`,
      idempotencyKey ? { idempotencyKey } : {},
    );
    return (response.data?.data || null) as JsonRecord | null;
  },
  verifyWebinarPayment: async (payload) => {
    const response = await axios.post(`${BASE_URL}/payments/verify`, payload);
    return response.data;
  },
}));
