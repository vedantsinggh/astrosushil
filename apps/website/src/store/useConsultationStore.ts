import { create } from 'zustand';
import axios from 'axios';
import toast from 'react-hot-toast';
import { showError, extractErrorMessage } from '../utils/toast';
import { API_BASE_URL } from '../config/api';
import type {
  ConsultationPlan,
  ConsultationSlot,
  ConsultationBookingPayload,
  ConsultationBookingResult,
  ConsultationModeView,
} from '../types/consultation';

type JsonRecord = Record<string, unknown>;
type Result<T = unknown> = { success: boolean; data?: T; message?: unknown; error?: string };
type Consultation = ConsultationPlan;
type ConsultationState = {
  consultations: Consultation[];
  consultation: Consultation | null;
  slots: ConsultationSlot[];
  myBookings: JsonRecord[];
  consultationsLoading: boolean;
  consultationLoading: boolean;
  slotsLoading: boolean;
  bookingLoading: boolean;
  myBookingsLoading: boolean;
  paymentVerificationLoading: boolean;
  error: string | null;
  getConsultations: (params?: JsonRecord) => Promise<Result<Consultation[]>>;
  getConsultationById: (id: string) => Promise<Result<Consultation | null>>;
  getSlots: (params?: JsonRecord) => Promise<Result<ConsultationSlot[]>>;
  createUserBooking: (payload: ConsultationBookingPayload) => Promise<Result<ConsultationBookingResult>>;
  verifyConsultationPayment: (payload: JsonRecord) => Promise<Result>;
  getMyBookings: (params?: JsonRecord) => Promise<Result<JsonRecord[]>>;
  downloadBookingInvoice: (bookingId: string, orderId?: string) => Promise<Result>;
  cancelBooking: (bookingId: string, reason?: string) => Promise<Result>;
  clearConsultation: () => void;
};
const BASE = API_BASE_URL;
const URL = `${BASE}/consultation`;
const normalize = (value: unknown): Consultation | null => {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const modes = Array.isArray(item.modes)
    ? item.modes.flatMap((value, index) => {
        if (!value || typeof value !== 'object') return [];
        const mode = value as Record<string, unknown>;
        const rawMode = String(mode.mode || '').toLowerCase();
        if (!['audio', 'video', 'in_person', 'message'].includes(rawMode)) return [];
        const pricePaise = typeof mode.pricePaise === 'number' ? mode.pricePaise : 0;
        const priceWithGstPaise =
          typeof mode.priceWithGstPaise === 'number' ? mode.priceWithGstPaise : pricePaise;
        return [
          {
            ...mode,
            _id:
              typeof mode._id === 'string'
                ? mode._id
                : typeof mode.catalogId === 'string'
                  ? mode.catalogId
                  : String(index),
            mode: rawMode as ConsultationPlan['mode'],
            price:
              typeof mode.price === 'number' || typeof mode.price === 'object'
                ? (mode.price as ConsultationModeView['price'])
                : pricePaise / 100,
            priceWithGst: typeof mode.priceWithGst === 'number' ? mode.priceWithGst : priceWithGstPaise / 100,
          },
        ];
      })
    : [];
  return {
    ...item,
    title: typeof item.title === 'string' ? item.title : '',
    _id: typeof item._id === 'string' ? item._id : typeof item.id === 'string' ? item.id : undefined,
    duration:
      typeof item.duration === 'number'
        ? item.duration
        : typeof item.durationMinutes === 'number'
          ? item.durationMinutes
          : undefined,
    modes,
  } as Consultation;
};
const listOf = (value: unknown): JsonRecord[] =>
  Array.isArray(value)
    ? value.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
    : [];

export const useConsultationStore = create<ConsultationState>((set) => ({
  consultations: [],
  consultation: null,
  slots: [],
  myBookings: [],
  consultationsLoading: false,
  consultationLoading: false,
  slotsLoading: false,
  bookingLoading: false,
  myBookingsLoading: false,
  paymentVerificationLoading: false,
  error: null,
  getConsultations: async (params = {}) => {
    try {
      set({ consultationsLoading: true, error: null });
      const response = await axios.get(`${URL}/types`, { params });
      const list = listOf(response.data?.data)
        .map(normalize)
        .filter((item): item is Consultation => item !== null);
      set({ consultations: list });
      return { success: true, data: list };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch consultations');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ consultationsLoading: false });
    }
  },
  getConsultationById: async (id) => {
    try {
      set({ consultationLoading: true, error: null });
      const response = await axios.get(`${URL}/types/${id}`);
      const item = normalize(response.data?.data);
      set({ consultation: item });
      return { success: true, data: item };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch consultation');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ consultationLoading: false });
    }
  },
  getSlots: async (params = {}) => {
    try {
      set({ slotsLoading: true, error: null });
      const response = await axios.get(`${URL}/slots`, { params });
      const slots = listOf(response.data?.data).flatMap((item) =>
        typeof item.startTime === 'string' && typeof item.endTime === 'string'
          ? [
              {
                startTime: item.startTime,
                endTime: item.endTime,
                ...(typeof item.id === 'string' ? { id: item.id } : {}),
              },
            ]
          : [],
      );
      set({ slots });
      return {
        success: true,
        data: slots,
        message: typeof response.data?.message === 'string' ? response.data.message : undefined,
      };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch slots');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ slotsLoading: false });
    }
  },
  createUserBooking: async (payload) => {
    try {
      set({ bookingLoading: true, error: null });
      const response = await axios.post(`${URL}/book`, payload);
      return {
        success: true,
        data: response.data?.data as ConsultationBookingResult,
        message: response.data?.message,
      };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to book consultation');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ bookingLoading: false });
    }
  },
  verifyConsultationPayment: async (payload) => {
    try {
      set({ paymentVerificationLoading: true, error: null });
      const response = await axios.post(`${URL}/verify-payment`, payload);
      return { success: true, data: response.data?.data, message: response.data?.message };
    } catch (error) {
      const message = extractErrorMessage(error, 'Payment verification failed');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ paymentVerificationLoading: false });
    }
  },
  getMyBookings: async (params = {}) => {
    try {
      set({ myBookingsLoading: true, error: null });
      const response = await axios.get(`${URL}/my-bookings`, { params });
      const bookings = listOf(response.data?.data);
      set({ myBookings: bookings });
      return { success: true, data: bookings };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch bookings');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ myBookingsLoading: false });
    }
  },
  downloadBookingInvoice: async (bookingId, orderId) => {
    try {
      let resolved = orderId;
      if (!resolved) {
        const info = await axios.get(`${URL}/my-bookings/${bookingId}/invoice`, { withCredentials: true });
        resolved = info.data?.data?.orderId ?? info.data?.orderId;
      }
      if (!resolved) {
        toast.error('Invoice PDF is not available for this booking.');
        return { success: false };
      }
      const response = await axios.get(`${BASE}/invoices/orders/${resolved}/pdf`, {
        withCredentials: true,
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `invoice-${bookingId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      return { success: true };
    } catch (error) {
      showError(error);
      return { success: false };
    }
  },
  cancelBooking: async (bookingId, reason = '') => {
    try {
      const response = await axios.post(`${URL}/bookings/${bookingId}/cancel`, reason ? { reason } : {});
      const updated = response.data?.data as JsonRecord | undefined;
      set((state) => ({
        myBookings: state.myBookings.map((booking) =>
          (booking.id ?? booking._id) === bookingId
            ? { ...booking, ...(updated || {}), status: updated?.status ?? 'cancelled' }
            : booking,
        ),
      }));
      toast.success('Consultation cancelled successfully.');
      return { success: true, data: updated };
    } catch (error) {
      showError(error);
      return { success: false, error: extractErrorMessage(error, 'Failed to cancel booking') };
    }
  },
  clearConsultation: () => set({ consultation: null, slots: [] }),
}));
