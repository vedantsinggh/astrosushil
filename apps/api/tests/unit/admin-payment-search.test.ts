import { describe, expect, it } from "vitest";
import {
  paymentAmountLabel,
  paymentCheckMessage,
  paymentSyncConfirmation,
} from "../../../admin/lib/payment-search";

describe("Admin Payment Health search and action copy", () => {
  it("keeps read-only check outcomes clear and distinct", () => {
    expect(
      paymentCheckMessage({ status: "CAPTURED", paymentId: "pay_123" }),
    ).toContain("This check did not synchronize the order");
    expect(paymentCheckMessage({ status: "UNPAID" })).toContain(
      "No captured payment",
    );
    expect(paymentCheckMessage({ status: "ALREADY_SETTLED" })).toContain(
      "already settled",
    );
    expect(paymentCheckMessage({ status: "MISMATCH" })).toContain(
      "Do not synchronize it",
    );
    expect(paymentCheckMessage({ status: "VERIFICATION_FAILED" })).toContain(
      "could not be verified",
    );
  });

  it("requires an explicit confirmation that does not authorize charging or refunds", () => {
    const confirmation = paymentSyncConfirmation("INV-AS/42");
    expect(confirmation).toContain("INV-AS/42");
    expect(confirmation).toContain("exact captured Razorpay payment");
    expect(confirmation).toContain("will not create a payment, capture money");
    expect(confirmation).toContain("issue a refund");
  });

  it("formats the customer-paid amount and currency", () => {
    expect(paymentAmountLabel(129900, "INR")).toBe("1299.00 INR");
  });
});
