/**
 * API functions for "Order report for customer": staff place a PDF report order for a customer
 * and choose how it is paid. Backend: apps/api/src/modules/reports/staff-report-orders.*.
 *
 * Amounts are INR paise and are always calculated by the server; this form never sends a price.
 */
import { call, callData, jsonBody, qs } from './sales';

export type ReportLanguage = 'en' | 'hi';
export const LANGUAGE_NAMES: Record<string, string> = { en: 'English', hi: 'Hindi' };

export const MANUAL_PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'OTHER'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<ManualPaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CARD: 'Card',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

export type PaymentOption = 'PAYMENT_LINK' | 'MANUAL' | 'PAY_LATER' | 'COMPLIMENTARY';
export const PAYMENT_OPTION_LABELS: Record<PaymentOption, string> = {
  PAYMENT_LINK: 'Razorpay payment link',
  MANUAL: 'Payment already received',
  PAY_LATER: 'Pay later',
  COMPLIMENTARY: 'Complimentary',
};

// ---------------------------------------------------------------------------
// Report products (`GET /web/reports`, the list the website sells from)
// ---------------------------------------------------------------------------

export interface ReportProduct {
  _id: string;
  name: string;
  slug: string;
  reportType: string;
  pricePaise: number;
  priceWithGstPaise: number;
  languages: string[];
  isActive: boolean;
  availableForPurchase: boolean;
  /** `matchMakingDetails`: two people (groom and bride). */
  requires: 'customerDetails' | 'matchMakingDetails';
}

export function listReportProducts(): Promise<ReportProduct[]> {
  return callData<ReportProduct[]>('/web/reports');
}

// ---------------------------------------------------------------------------
// The customer's saved birth profiles (`GET /admin/users/:id`, permission users:read)
// ---------------------------------------------------------------------------

export interface SavedBirthProfile {
  id: string;
  name: string;
  dateOfBirth: string;
  timeOfBirth: string;
  placeName: string | null;
}

export async function listCustomerBirthProfiles(userId: string): Promise<SavedBirthProfile[]> {
  const data = await call<{ birthProfiles?: SavedBirthProfile[] }>(`/admin/users/${encodeURIComponent(userId)}`);
  return data.birthProfiles ?? [];
}

// ---------------------------------------------------------------------------
// Place search (`GET /locations/search`)
// ---------------------------------------------------------------------------

export interface PlaceResult {
  id: string;
  name: string;
  displayName: string;
  country: string;
  countryCode: string;
  state?: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export function searchPlaces(q: string, limit: number = 8): Promise<PlaceResult[]> {
  return call<PlaceResult[]>(`/locations/search${qs({ q: q.trim(), limit })}`);
}

// ---------------------------------------------------------------------------
// Staff report orders
// ---------------------------------------------------------------------------

export interface BirthDetailsInput {
  fullName: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
  /** HH:mm:ss */
  timeOfBirth: string;
  birthPlace: string;
  gender: 'male' | 'female' | 'other';
  latitude: number;
  longitude: number;
  timezone?: string;
}

export type ReportPersonInput = { birthProfileId: string } | { details: BirthDetailsInput };

export interface ManualReceived {
  method: ManualPaymentMethod;
  reference?: string;
}

export type StaffPaymentInput =
  | { option: 'PAYMENT_LINK'; notifySms: boolean; notifyEmail: boolean; expiresInDays: number }
  | { option: 'MANUAL'; received: ManualReceived }
  | { option: 'PAY_LATER' }
  | { option: 'COMPLIMENTARY' };

export interface CreateStaffReportOrderInput {
  userId?: string;
  name?: string;
  phone?: string;
  email?: string;
  item: { reportId: string; language: ReportLanguage; person: ReportPersonInput; partner?: ReportPersonInput };
  payment: StaffPaymentInput;
  couponCode?: string;
  discountPaise?: number;
  note?: string;
}

export interface StaffReportOrder {
  id: string;
  createdAt: string;
  paidAt: string | null;
  status: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  amountPaise: number;
  discountPaise: number;
  taxPaise: number;
  customer: { id: string; fullName: string | null; email: string | null; phoneNumber: string | null };
  report: { catalogId: string | null; title: string; language: string } | null;
  reports: Array<{ id: string; status: string; completedAt: string | null; language: string | null }>;
  invoiceNumber: string | null;
  paymentOption: PaymentOption | null;
  paymentLink: { id: string; shortUrl: string; expiresAt: string; isTestMode: boolean } | null;
  received: { method: ManualPaymentMethod; reference: string | null; recordedAt: string } | null;
  note: string | null;
  createdByName: string | null;
}

export type StaffOrderStatusFilter = 'ALL' | 'WAITING' | 'PAID' | 'CANCELLED';

export interface StaffReportOrderPage {
  items: StaffReportOrder[];
  total: number;
  page: number;
  pageSize: number;
}

/** True while the order can still be paid, cancelled or have its link sent again. */
export function isWaiting(order: Pick<StaffReportOrder, 'status'>): boolean {
  return order.status === 'PENDING' || order.status === 'FAILED';
}

export function listStaffReportOrders(params: { status: StaffOrderStatusFilter; page: number; pageSize: number }): Promise<StaffReportOrderPage> {
  return callData<StaffReportOrderPage>(`/admin/report-orders${qs(params)}`);
}

export function createStaffReportOrder(body: CreateStaffReportOrderInput): Promise<StaffReportOrder> {
  return callData<StaffReportOrder>('/admin/report-orders', jsonBody('POST', body));
}

export function markStaffReportOrderPaid(id: string, body: { received: ManualReceived; note?: string }): Promise<StaffReportOrder> {
  return callData<StaffReportOrder>(`/admin/report-orders/${encodeURIComponent(id)}/mark-paid`, jsonBody('POST', body));
}

export function cancelStaffReportOrder(id: string): Promise<StaffReportOrder> {
  return callData<StaffReportOrder>(`/admin/report-orders/${encodeURIComponent(id)}/cancel`, jsonBody('POST'));
}

export function resendStaffReportLink(id: string, medium: 'sms' | 'email'): Promise<StaffReportOrder> {
  return callData<StaffReportOrder>(`/admin/report-orders/${encodeURIComponent(id)}/resend-link`, jsonBody('POST', { medium }));
}

/** Copies text to the clipboard; false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Plain-language state of a staff report order, for a badge. */
export function staffOrderState(order: Pick<StaffReportOrder, 'status' | 'paidAt'>): { label: string; tone: 'success' | 'warning' | 'danger' | 'info' } {
  if (order.status === 'CANCELLED') return { label: 'Cancelled', tone: 'danger' };
  if (order.status === 'REFUNDED' || order.status === 'PARTIALLY_REFUNDED') return { label: order.status === 'REFUNDED' ? 'Refunded' : 'Partly refunded', tone: 'info' };
  if (isWaiting(order)) return { label: 'Waiting for payment', tone: 'warning' };
  if (order.paidAt || order.status === 'PAID' || order.status === 'FULFILLED') return { label: 'Paid', tone: 'success' };
  return { label: order.status, tone: 'info' };
}
