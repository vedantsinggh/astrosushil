import axios from "axios";
import { API_BASE_URL } from "../config/api";

const CHECKOUT_URL = `${API_BASE_URL}/checkout`;

export async function startCheckout(payload) {
  const response = await axios.post(
    `${CHECKOUT_URL}/start`,
    payload,
    { withCredentials: true }
  );
  return response.data;
}

export async function sendCheckoutOtp(checkoutId, channel) {
  const response = await axios.post(
    `${CHECKOUT_URL}/send-otp`,
    { checkoutId, channel },
    { withCredentials: true }
  );
  return response.data;
}

export async function verifyCheckoutOtp(checkoutId, channel, otp) {
  const response = await axios.post(
    `${CHECKOUT_URL}/verify-otp`,
    { checkoutId, channel, otp },
    { withCredentials: true }
  );
  return response.data;
}

export async function completeCheckout(checkoutId) {
  const response = await axios.post(
    `${CHECKOUT_URL}/complete`,
    { checkoutId },
    { withCredentials: true }
  );
  return response;
}


export async function transferGuestCart(
  transferKey, items, expectedUserId
) {
  const response = await axios.post(
    `${API_BASE_URL}/cart/guest-transfer`,
    { transferKey, items, expectedUserId },
    { withCredentials: true }
  );

  const result = response.data?.data;

  if (
    !result ||
    typeof result.alreadyTransferred !== "boolean" ||
    !Array.isArray(result.cart?.items)
  ) {
    throw new Error("Unable to confirm cart transfer");
  }

  return result;
}


export async function quoteGuestCart(items) {
  const response = await axios.post(
    `${CHECKOUT_URL}/cart-quote`,
    { items },
    { withCredentials: true }
  );

  const result = response.data?.data;

  if (!Array.isArray(result?.items)) {
    throw new Error("Unable to calculate cart total");
  }

  return result;
}


export async function saveGuestAddress(expectedUserId, details) {
  const response = await axios.post(
    `${API_BASE_URL}/account/addresses/guest`,
    {
      expectedUserId,
      fullName: details.fullName,
      phoneNumber: details.phoneNumber,
      addressLine1: details.addressLine1,
      addressLine2: details.addressLine2 || "",
      city: details.city,
      state: details.state,
      postalCode: details.postalCode,
      type: details.type || "home",
    },
    { withCredentials: true }
  );

  const address = response.data?.data;

  if (
    response.data?.success !== true ||
    !address?.id ||
    address.userId !== expectedUserId
  ) {
    throw new Error("Unable to confirm saved delivery address");
  }

  return address;
}


export async function sendAutomaticCheckoutOtp(checkoutId) {
  const response = await axios.post(
    `${CHECKOUT_URL}/send-auto-otp`,
    { checkoutId },
    { withCredentials: true }
  );

  return response.data;
}

export async function verifyAutomaticCheckoutOtp(checkoutId, otp) {
  const response = await axios.post(
    `${CHECKOUT_URL}/verify-auto-otp`,
    { checkoutId, otp },
    { withCredentials: true }
  );

  return response.data;
}
