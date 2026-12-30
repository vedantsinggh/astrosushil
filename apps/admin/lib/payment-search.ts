export type PaymentCheckStatus =
  | "CAPTURED"
  | "UNPAID"
  | "ALREADY_SETTLED"
  | "MISMATCH"
  | "VERIFICATION_FAILED";

export function paymentCheckMessage(result: {
  status: PaymentCheckStatus;
  paymentId?: string;
}): string {
  switch (result.status) {
    case "CAPTURED":
      return `Razorpay confirms a captured payment${result.paymentId ? ` (${result.paymentId})` : ""}. This check did not synchronize the order.`;
    case "UNPAID":
      return "No captured payment was found in Razorpay.";
    case "ALREADY_SETTLED":
      return "This order is already settled in the application.";
    case "MISMATCH":
      return "Razorpay reports a capture, but its order ID, amount, or currency does not match this order. Do not synchronize it.";
    case "VERIFICATION_FAILED":
      return "Payment status could not be verified. Try again later or review the audit history.";
  }
}

export function paymentSyncConfirmation(orderNumber: string): string {
  return [
    `Verify and synchronize payment for ${orderNumber}?`,
    "Only an exact captured Razorpay payment will be synchronized.",
    "This will not create a payment, capture money, or issue a refund.",
  ].join("\n\n");
}

export function paymentAmountLabel(
  amountMinor: number,
  currency: string,
): string {
  return `${(amountMinor / 100).toFixed(2)} ${currency}`;
}
