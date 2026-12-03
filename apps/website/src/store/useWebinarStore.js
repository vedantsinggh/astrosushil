import { create } from "zustand";
import axios from "axios";
import { API_BASE_URL as BASE_URL } from "../config/api";

export const useWebinarStore = create((set) => ({
  webinars: [],
  pagination: { page: 1, limit: 12, total: 0, totalPages: 1 },
  seriesList: [],
  myWebinars: [],
  loading: false,
  error: null,

  fetchPublicWebinars: async (params = {}) => {
    set({ loading: true, error: null });
    try {
      const res = await axios.get(`${BASE_URL}/webinars`, { params });
      const data = res.data?.data ?? { items: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 1 } };
      set({ webinars: data.items || [], pagination: data.pagination, loading: false });
      return data;
    } catch (err) {
      const msg = err.response?.data?.error?.message || err.response?.data?.message || "Failed to load webinars";
      set({ error: msg, loading: false });
      return null;
    }
  },

  fetchPublicSeries: async (params = {}) => {
    try {
      const res = await axios.get(`${BASE_URL}/webinar-series`, { params });
      const items = res.data?.data?.items || [];
      set({ seriesList: items });
      return items;
    } catch {
      return [];
    }
  },

  fetchWebinarDetail: async (idOrSlug, isAuthenticated = false) => {
    const url = isAuthenticated
      ? `${BASE_URL}/users/me/webinars/${encodeURIComponent(idOrSlug)}`
      : `${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}`;
    const res = await axios.get(url);
    return res.data?.data?.webinar ?? null;
  },

  fetchSeriesDetail: async (idOrSlug) => {
    const res = await axios.get(`${BASE_URL}/webinar-series/${encodeURIComponent(idOrSlug)}`);
    return res.data?.data?.series ?? null;
  },

  fetchMyWebinars: async (params = {}) => {
    set({ loading: true, error: null });
    try {
      const res = await axios.get(`${BASE_URL}/users/me/webinars`, { params });
      const data = res.data?.data ?? { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } };
      set({ myWebinars: data.items || [], loading: false });
      return data;
    } catch (err) {
      const msg = err.response?.data?.error?.message || err.response?.data?.message || "Failed to load your webinars";
      set({ error: msg, loading: false });
      return null;
    }
  },

  requestJoinLink: async (idOrSlug) => {
    const res = await axios.get(`${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/join`);
    return res.data?.data ?? null;
  },

  requestRecordingAccess: async (idOrSlug, recordingId) => {
    const res = await axios.get(`${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/recording`, {
      params: recordingId ? { recordingId } : undefined,
    });
    return res.data?.data ?? null;
  },

  initiateWebinarPurchase: async (idOrSlug, idempotencyKey) => {
    const res = await axios.post(`${BASE_URL}/webinars/${encodeURIComponent(idOrSlug)}/purchase`, {
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    return res.data?.data ?? null;
  },

  verifyWebinarPayment: async (payload) => {
    const res = await axios.post(`${BASE_URL}/payments/verify`, payload);
    return res.data;
  },
}));
