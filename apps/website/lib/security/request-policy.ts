export type PaymentVerificationPayload = {
  orderId?: unknown;
  razorpay_payment_id?: unknown;
  razorpay_order_id?: unknown;
  razorpay_signature?: unknown;
};

export function privateRequestInit(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    credentials: 'include',
    cache: 'no-store',
  };
}

export function checkoutOtpRequired(
  checkoutOtpEnabled: boolean,
  authInitialized: boolean,
  isAuthenticated: boolean,
): boolean {
  return checkoutOtpEnabled && authInitialized && !isAuthenticated;
}

export function isPaymentVerificationPayloadComplete(payload: PaymentVerificationPayload): boolean {
  return [
    payload.orderId,
    payload.razorpay_payment_id,
    payload.razorpay_order_id,
    payload.razorpay_signature,
  ].every((value) => typeof value === 'string' && value.trim().length > 0);
}
