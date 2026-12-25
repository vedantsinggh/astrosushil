import { create } from 'zustand';
import axios from 'axios';
import { showError, showSuccess, extractErrorMessage } from '../utils/toast';
import { API_BASE_URL } from '../config/api';

type Report = { slug?: string; coverImage?: string; [key: string]: unknown };
type ReportPayload = Record<string, unknown>;
type Result<T = unknown> = { success: boolean; data?: T; error?: string };
type ReportState = {
  reports: Report[];
  report: Report | null;
  reportOrders: Report[];
  loading: boolean;
  buying: boolean;
  verifying: boolean;
  error: string | null;
  getReports: (params?: ReportPayload) => Promise<Result<Report[]>>;
  getReportById: (id: string) => Promise<Result<Report | null>>;
  getReportBySlug: (slug: string) => Promise<Result<Report | null>>;
  getReportOrders: () => Promise<Result<Report[]>>;
  buyReport: (payload: ReportPayload) => Promise<Result>;
  verifyReportPayment: (paymentData: ReportPayload) => Promise<Result>;
  downloadReportInvoice: (orderId: string) => Promise<Result>;
  clearReport: () => void;
};
const REPORT_URL = `${API_BASE_URL}/report`;
const FALLBACK_COVER_IMAGES: Record<string, string> = {
  'mini-horoscope': '/Image/Reports/mini-horscope.webp',
  'basic-horoscope': '/Image/Reports/basic-horscope.webp',
  'pro-horoscope': '/Image/Reports/pro-horscope.webp',
  'match-making': '/Image/Reports/match-making.webp',
};
const withReportCover = (value: unknown): Report | null => {
  if (!value || typeof value !== 'object') return null;
  const report = value as Report;
  return {
    ...report,
    coverImage:
      typeof report.coverImage === 'string' && report.coverImage
        ? report.coverImage
        : FALLBACK_COVER_IMAGES[report.slug || ''] || '/Image/Reports.webp',
  };
};
const authHeaders = () => ({ withCredentials: true });

const useReportStore = create<ReportState>((set) => ({
  reports: [],
  report: null,
  reportOrders: [],
  loading: false,
  buying: false,
  verifying: false,
  error: null,
  getReports: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(REPORT_URL, { params });
      const list = Array.isArray(response.data?.data)
        ? response.data.data
            .map(withReportCover)
            .filter((item: Report | null): item is Report => item !== null)
        : [];
      set({ reports: list });
      return { success: true, data: list };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch reports');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getReportById: async (id) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${REPORT_URL}/${id}`);
      const item = withReportCover(response.data?.data);
      set({ report: item });
      return { success: true, data: item };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch report');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getReportBySlug: async (slug) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${REPORT_URL}/slug/${slug}`);
      const item = withReportCover(response.data?.data);
      set({ report: item });
      return { success: true, data: item };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch report');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getReportOrders: async () => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${REPORT_URL}/orders`, authHeaders());
      const data = Array.isArray(response.data?.data) ? response.data.data : [];
      set({ reportOrders: data });
      return { success: true, data };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch reports');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  buyReport: async (payload) => {
    try {
      set({ buying: true, error: null });
      const response = await axios.post(`${REPORT_URL}/buy`, payload, authHeaders());
      return { success: true, data: response.data?.data };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to buy report');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ buying: false });
    }
  },
  verifyReportPayment: async (paymentData) => {
    try {
      set({ verifying: true, error: null });
      const response = await axios.post(`${REPORT_URL}/verify-payment`, paymentData, authHeaders());
      showSuccess(response);
      return { success: true, data: response.data?.data };
    } catch (error) {
      const message = extractErrorMessage(error, 'Payment verification failed');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ verifying: false });
    }
  },
  downloadReportInvoice: async (orderId) => {
    try {
      const response = await axios.get(`${API_BASE_URL}/invoices/orders/${orderId}/pdf`, {
        ...authHeaders(),
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const link = document.createElement('a');
      link.href = window.URL.createObjectURL(blob);
      link.download = `report-invoice-${orderId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      return { success: true };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to download invoice');
      showError(error);
      return { success: false, error: message };
    }
  },
  clearReport: () => set({ report: null }),
}));
export default useReportStore;
