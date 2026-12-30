/**
 * API functions for "Order product for customer": staff place a shop order for a customer and
 * choose how it is paid, like "Order report for customer". Backend:
 * apps/api/src/modules/shop-orders/staff-product-orders.*.
 *
 * Amounts are INR paise and are always calculated by the server; this form never sends a price.
 */
import { callData, jsonBody, qs } from "./sales";
import type {
  ManualPaymentMethod,
  ManualReceived,
  PaymentOption,
  StaffOrderStatusFilter,
  StaffPaymentInput,
} from "./report-orders";

export type NewAddressInput = {
  fullName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
  countryCode?: string;
};

export type AddressChoice = { addressId: string } | NewAddressInput;

export interface StaffProductItemInput {
  productId: string;
  variantId?: string;
  quantity: number;
}

interface StaffProductSelectionBase {
  userId?: string;
  items: StaffProductItemInput[];
  handedOver: boolean;
  couponCode?: string;
  shippingOverridePaise?: number;
}

/** Price check: a saved address, or only the country of an address still being typed. */
export interface StaffProductQuoteInput extends StaffProductSelectionBase {
  address?: { addressId: string };
  countryCode?: string;
}

export interface CreateStaffProductOrderInput
  extends StaffProductSelectionBase {
  address?: AddressChoice;
  name?: string;
  phone?: string;
  email?: string;
  payment: StaffPaymentInput;
  note?: string;
}

export interface SavedAddress {
  id: string;
  fullName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  countryCode: string;
  isDefault: boolean;
}

export interface StaffProductQuote {
  items: Array<{
    productId: string;
    variantKey: string;
    title: string | null;
    variantLabel: string | null;
    quantity: number;
    physical: boolean;
    unitPricePaise: number | null;
    payablePaise: number | null;
    problem: string | null;
  }>;
  hasPhysical: boolean;
  itemsTotalPaise: number;
  discountPaise: number;
  couponCode: string | null;
  couponError: string | null;
  taxPaise: number;
  taxAddedPaise: number;
  shippingPaise: number;
  totalPaise: number;
  defaultShippingPaise: number;
}

export interface StaffProductOrder {
  id: string;
  createdAt: string;
  paidAt: string | null;
  status: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  shopStatus: string | null;
  amountPaise: number;
  shippingPaise: number;
  shippingOverridePaise: number | null;
  defaultShippingPaise: number | null;
  taxPaise: number;
  discountPaise: number;
  items: Array<{
    title: string;
    variantLabel: string | null;
    quantity: number;
    totalPaise: number;
  }>;
  customer: {
    id: string;
    fullName: string | null;
    email: string | null;
    phoneNumber: string | null;
  };
  invoiceNumber: string | null;
  handedOver: boolean;
  listTotalPaise: number | null;
  paymentOption: PaymentOption | null;
  paymentLink: {
    id: string;
    shortUrl: string;
    expiresAt: string;
    isTestMode: boolean;
  } | null;
  received: {
    method: ManualPaymentMethod;
    reference: string | null;
    recordedAt: string;
  } | null;
  note: string | null;
  createdByName: string | null;
}

export interface StaffProductOrderPage {
  items: StaffProductOrder[];
  total: number;
  page: number;
  pageSize: number;
}

const BASE = "/admin/product-orders";

export function listCustomerAddresses(userId: string): Promise<SavedAddress[]> {
  return callData<SavedAddress[]>(
    `${BASE}/customers/${encodeURIComponent(userId)}/addresses`,
  );
}

export function quoteStaffProductOrder(
  body: StaffProductQuoteInput,
): Promise<StaffProductQuote> {
  return callData<StaffProductQuote>(`${BASE}/quote`, jsonBody("POST", body));
}

export function createStaffProductOrder(
  body: CreateStaffProductOrderInput,
): Promise<StaffProductOrder> {
  return callData<StaffProductOrder>(BASE, jsonBody("POST", body));
}

export function listStaffProductOrders(params: {
  status: StaffOrderStatusFilter;
  page: number;
  pageSize: number;
}): Promise<StaffProductOrderPage> {
  return callData<StaffProductOrderPage>(`${BASE}${qs(params)}`);
}

export function getStaffProductOrder(id: string): Promise<StaffProductOrder> {
  return callData<StaffProductOrder>(`${BASE}/${encodeURIComponent(id)}`);
}

export function markStaffProductOrderPaid(
  id: string,
  body: { received: ManualReceived; note?: string },
): Promise<StaffProductOrder> {
  return callData<StaffProductOrder>(
    `${BASE}/${encodeURIComponent(id)}/mark-paid`,
    jsonBody("POST", body),
  );
}

export function cancelStaffProductOrder(
  id: string,
): Promise<StaffProductOrder> {
  return callData<StaffProductOrder>(
    `${BASE}/${encodeURIComponent(id)}/cancel`,
    jsonBody("POST"),
  );
}

export function resendStaffProductLink(
  id: string,
  medium: "sms" | "email",
): Promise<StaffProductOrder> {
  return callData<StaffProductOrder>(
    `${BASE}/${encodeURIComponent(id)}/resend-link`,
    jsonBody("POST", { medium }),
  );
}
