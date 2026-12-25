import axios, { type AxiosResponse } from 'axios';
import { API_BASE_URL } from '../config/api';

const CHECKOUT_URL = `${API_BASE_URL}/checkout`;
type JsonObject = Record<string, unknown>;

export type GuestAddressDetails = {
  fullName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  type?: string;
};

export type GuestCartTransfer = {
  alreadyTransferred: boolean;
  cart: { items: readonly unknown[] };
};

export async function startCheckout(payload: JsonObject): Promise<unknown> {
  const response = await axios.post(`${CHECKOUT_URL}/start`, payload, { withCredentials: true });
  return response.data;
}

export async function sendCheckoutOtp(checkoutId: string, channel: string): Promise<unknown> {
  const response = await axios.post(
    `${CHECKOUT_URL}/send-otp`,
    { checkoutId, channel },
    { withCredentials: true },
  );
  return response.data;
}

export async function verifyCheckoutOtp(checkoutId: string, channel: string, otp: string): Promise<unknown> {
  const response = await axios.post(
    `${CHECKOUT_URL}/verify-otp`,
    { checkoutId, channel, otp },
    { withCredentials: true },
  );
  return response.data;
}

export async function completeCheckout(checkoutId: string): Promise<AxiosResponse<unknown>> {
  return axios.post(`${CHECKOUT_URL}/complete`, { checkoutId }, { withCredentials: true });
}

export async function transferGuestCart(
  transferKey: string,
  items: readonly unknown[],
  expectedUserId: string,
): Promise<GuestCartTransfer> {
  const response = await axios.post(
    `${API_BASE_URL}/cart/guest-transfer`,
    { transferKey, items, expectedUserId },
    { withCredentials: true },
  );
  const result = response.data?.data as Partial<GuestCartTransfer> | undefined;
  if (!result || typeof result.alreadyTransferred !== 'boolean' || !Array.isArray(result.cart?.items)) {
    throw new Error('Unable to confirm cart transfer');
  }
  return result as GuestCartTransfer;
}

export async function quoteGuestCart(
  items: readonly unknown[],
): Promise<JsonObject & { items: readonly unknown[] }> {
  const response = await axios.post(`${CHECKOUT_URL}/cart-quote`, { items }, { withCredentials: true });
  const result = response.data?.data as (JsonObject & { items?: unknown }) | undefined;
  if (!result || !Array.isArray(result.items)) throw new Error('Unable to calculate cart total');
  return result as JsonObject & { items: readonly unknown[] };
}

export async function saveGuestAddress(
  expectedUserId: string,
  details: GuestAddressDetails,
): Promise<JsonObject> {
  const response = await axios.post(
    `${API_BASE_URL}/account/addresses/guest`,
    {
      expectedUserId,
      ...details,
      addressLine2: details.addressLine2 || '',
      type: details.type || 'home',
    },
    { withCredentials: true },
  );
  const address = response.data?.data as (JsonObject & { id?: unknown; userId?: unknown }) | undefined;
  if (
    response.data?.success !== true ||
    typeof address?.id !== 'string' ||
    address.userId !== expectedUserId
  ) {
    throw new Error('Unable to confirm saved delivery address');
  }
  return { ...address, id: address.id };
}

export async function sendAutomaticCheckoutOtp(checkoutId: string): Promise<unknown> {
  const response = await axios.post(
    `${CHECKOUT_URL}/send-auto-otp`,
    { checkoutId },
    { withCredentials: true },
  );
  return response.data;
}

export async function verifyAutomaticCheckoutOtp(checkoutId: string, otp: string): Promise<unknown> {
  const response = await axios.post(
    `${CHECKOUT_URL}/verify-auto-otp`,
    { checkoutId, otp },
    { withCredentials: true },
  );
  return response.data;
}
