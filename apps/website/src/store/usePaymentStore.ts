import axios from 'axios';
import { create } from 'zustand';
import toast from 'react-hot-toast';
import { API_BASE_URL as BASE_URL } from '../config/api';
import { useCartStore } from './useCartStore';
import { trackPurchase } from '../utils/analytics';
import { isPaymentVerificationPayloadComplete } from '../../lib/security/request-policy';
import { loadRazorpayScript } from '../utils/webinarCheckout';
import type { CheckoutCreateOrderInput, RazorpayVerificationPayload } from '../types/commerce';

type JsonRecord = Record<string, unknown>;
type Result<T = unknown> = { success: boolean; data?: T; error?: string };
interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => Promise<void>;
  prefill: { name: string; email: string; contact: string };
  theme: { color: string };
  modal: { ondismiss: () => void };
}
interface RazorpayInstance {
  open: () => void;
}
interface PaymentState {
  loading: boolean;
  processingPayment: boolean;
  order: JsonRecord | null;
  orders: JsonRecord[];
  ordersLoading: boolean;
  ordersError: string | null;
  error: string | null;
  getOrders: (params?: JsonRecord) => Promise<Result<JsonRecord[]>>;
  createOrder: (input: CheckoutCreateOrderInput) => Promise<Result<JsonRecord>>;
  verifyPayment: (payload: RazorpayVerificationPayload) => Promise<Result>;
  processPayment: (input: CheckoutCreateOrderInput) => Promise<Result>;
  getOrderDetails: (orderId: string) => Promise<Result<JsonRecord>>;
  downloadInvoice: (orderId: string) => Promise<Result>;
  clearOrder: () => void;
  clearError: () => void;
}
const ORDER_URL = `${BASE_URL}/orders`;
const record = (value: unknown): JsonRecord =>
  value && typeof value === 'object' ? (value as JsonRecord) : {};
const records = (value: unknown): JsonRecord[] =>
  Array.isArray(value)
    ? value.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
    : [];
const message = (error: unknown, fallback: string): string => {
  if (axios.isAxiosError(error)) {
    const data = record(error.response?.data);
    const nested = record(data.error);
    if (typeof nested.message === 'string') return nested.message;
    if (typeof data.message === 'string') return data.message;
    if (typeof data.error === 'string') return data.error;
  }
  return error instanceof Error && error.message ? error.message : fallback;
};
const idOf = (value: unknown): string => {
  const data = record(value);
  return typeof data.id === 'string' ? data.id : typeof data._id === 'string' ? data._id : '';
};

export const usePaymentStore = create<PaymentState>((set, get) => ({
  loading: false,
  processingPayment: false,
  order: null,
  orders: [],
  ordersLoading: false,
  ordersError: null,
  error: null,
  getOrders: async (params = {}) => {
    try {
      set({ ordersLoading: true, ordersError: null });
      const res = await axios.get(`${ORDER_URL}/my-orders`, { params });
      const data = record(res.data).data;
      const orders = Array.isArray(data) ? records(data) : records(record(data).orders);
      set({ orders });
      return { success: true, data: orders };
    } catch (error) {
      const text = message(error, 'Failed to fetch orders');
      set({ ordersError: text });
      return { success: false, error: text };
    } finally {
      set({ ordersLoading: false });
    }
  },
  createOrder: async (input) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.post(
        `${ORDER_URL}/create`,
        {
          paymentMethod: input.paymentMethod,
          addressId: input.addressId,
          currency: input.currency || 'INR',
          currencyRate: input.currencyRate || 1,
        },
        { withCredentials: true },
      );
      const data = record(record(res.data).data);
      set({ order: record(data.order) });
      return { success: true, data };
    } catch (error) {
      const text = message(error, 'Failed to create order');
      set({ error: text });
      return { success: false, error: text };
    } finally {
      set({ loading: false });
    }
  },
  verifyPayment: async (payload) => {
    try {
      set({ loading: true, error: null });
      if (!isPaymentVerificationPayloadComplete(payload))
        throw new Error('Payment verification response is incomplete');
      const res = await axios.post(`${ORDER_URL}/verify-payment`, payload, { withCredentials: true });
      return { success: true, data: record(res.data).data };
    } catch (error) {
      const text = message(error, 'Payment verification failed');
      set({ error: text });
      return { success: false, error: text };
    } finally {
      set({ loading: false });
    }
  },
  processPayment: async (input) => {
    try {
      set({ processingPayment: true, error: null });
      if (!(await loadRazorpayScript()) || !window.Razorpay) throw new Error('Failed to load Razorpay SDK');
      const result = await get().createOrder({
        paymentMethod: 'razorpay',
        addressId: input.addressId,
        currency: input.currency || 'INR',
        currencyRate: input.currencyRate || 1,
      });
      if (!result.success || !result.data) throw new Error(result.error || 'Failed to create order');
      const data = record(result.data);
      const order = record(data.order);
      const internalOrderId = idOf(order);
      const config = record(data.razorpayConfig);
      const key = config.key;
      const orderId = config.orderId;
      const amount = config.amount;
      if (!internalOrderId)
        throw new Error('The order response is missing its order ID. Please retry checkout.');
      if (typeof key !== 'string' || typeof orderId !== 'string' || typeof amount !== 'number')
        throw new Error('Payment gateway configuration is incomplete. Please contact support.');
      const RazorpayConstructor = window.Razorpay as unknown as new (
        options: RazorpayOptions,
      ) => RazorpayInstance;
      return await new Promise<Result>((resolve, reject) => {
        const rzp = new RazorpayConstructor({
          key,
          amount,
          currency: typeof config.currency === 'string' ? config.currency : 'INR',
          name: 'Astro Sushil',
          description: 'Order Payment',
          order_id: orderId,
          handler: async (response: RazorpayResponse) => {
            const verified = await get().verifyPayment({
              orderId: internalOrderId,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_signature: response.razorpay_signature,
            });
            set({ processingPayment: false });
            if (verified.success) {
              useCartStore.getState().clearCart();
              toast.success('Payment successful!');
              trackPurchase({
                orderId: internalOrderId,
                amount: amount / 100,
                productName: 'Astro Sushil Order',
              });
              resolve(verified);
            } else
              reject(
                new Error(verified.error || 'Payment verification failed. Contact support before retrying.'),
              );
          },
          prefill: {
            name:
              typeof input.name === 'string'
                ? input.name
                : typeof record(input.userDetails).name === 'string'
                  ? (record(input.userDetails).name as string)
                  : '',
            email:
              typeof record(input.userDetails).email === 'string'
                ? (record(input.userDetails).email as string)
                : '',
            contact:
              typeof record(input.userDetails).phone === 'string'
                ? (record(input.userDetails).phone as string)
                : '',
          },
          theme: { color: '#1A6B52' },
          modal: {
            ondismiss: () => {
              set({ processingPayment: false });
              reject(new Error('Payment cancelled by user'));
            },
          },
        });
        rzp.open();
      });
    } catch (error) {
      const text = message(error, 'Failed to process payment');
      set({ error: text, processingPayment: false });
      return { success: false, error: text };
    }
  },
  getOrderDetails: async (orderId) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${ORDER_URL}/${orderId}`, { withCredentials: true });
      const data = record(res.data).data;
      set({ order: record(data) });
      return { success: true, data: record(data) };
    } catch (error) {
      const text = message(error, 'Failed to fetch order details');
      set({ error: text });
      return { success: false, error: text };
    } finally {
      set({ loading: false });
    }
  },
  downloadInvoice: async (orderId) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${BASE_URL}/invoices/orders/${orderId}/pdf`, {
        responseType: 'blob',
        withCredentials: true,
      });
      const contentType = response.headers['content-type'];
      if (
        typeof contentType !== 'string' ||
        !contentType.includes('application/pdf') ||
        !response.data ||
        response.data.size < 1000
      )
        throw new Error('Invalid or corrupted PDF response');
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `invoice-${orderId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      return { success: true };
    } catch (error) {
      const text = message(error, 'Failed to download invoice');
      set({ error: text });
      return { success: false, error: text };
    } finally {
      set({ loading: false });
    }
  },
  clearOrder: () => set({ order: null }),
  clearError: () => set({ error: null }),
}));
