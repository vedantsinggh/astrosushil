import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoiceFindMany: vi.fn(),
  orderCount: vi.fn(),
  orderFindMany: vi.fn(),
  paymentTransactionFindMany: vi.fn(),
  auditLogFindMany: vi.fn(),
}));

vi.mock("../../src/services/prisma.service", () => ({
  prisma: {
    invoice: { findMany: mocks.invoiceFindMany },
    order: { count: mocks.orderCount, findMany: mocks.orderFindMany },
    paymentTransaction: { findMany: mocks.paymentTransactionFindMany },
    auditLog: { findMany: mocks.auditLogFindMany },
  },
}));

import { PaymentAdminSearchService } from "../../src/modules/payments/payment-admin-search.service";

const resultOrder = {
  id: "internal-order-id",
  razorpayOrderId: "order_gateway",
  razorpayPaymentId: "pay_gateway",
  amount: 129900,
  currency: "INR",
  paidAmountMinor: null,
  paidCurrency: "INR",
  status: "PENDING",
  paymentStatus: "PENDING",
  paymentMethod: "RAZORPAY",
  createdAt: new Date("2026-12-20T10:00:00.000Z"),
  automaticReconciliationAttemptCount: 2,
  automaticReconciliationLastCheckedAt: new Date("2026-12-20T16:00:00.000Z"),
  automaticReconciliationNextCheckAt: new Date("2026-12-21T10:00:00.000Z"),
  automaticReconciliationComplete: false,
  user: {
    fullName: "Asha Customer",
    email: "asha@example.test",
    phoneNumber: "+919876543210",
    customerProfile: { firstName: "Asha", lastName: "Customer" },
  },
  items: [{ itemType: "CONSULTATION", title: "Consultation", quantity: 1 }],
};

describe("Admin payment search", () => {
  const service = new PaymentAdminSearchService();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoiceFindMany
      .mockResolvedValueOnce([{ orderId: "internal-order-id" }])
      .mockResolvedValueOnce([
        { orderId: "internal-order-id", number: "INV-AS/42" },
      ]);
    mocks.orderCount.mockResolvedValue(21);
    mocks.orderFindMany.mockResolvedValue([resultOrder]);
    mocks.paymentTransactionFindMany.mockResolvedValue([
      {
        id: "transaction-1",
        orderId: "internal-order-id",
        status: "PENDING",
        amountMinor: 129900,
        currency: "INR",
        gatewayOrderId: "order_gateway",
        gatewayPaymentId: "pay_gateway",
        createdAt: new Date("2026-12-20T10:00:00.000Z"),
      },
    ]);
    mocks.auditLogFindMany.mockResolvedValue([
      {
        id: "audit-1",
        resource: "Order:internal-order-id",
        action: "PAYMENT_STATUS_CHECK",
        details: "Read-only Razorpay status result: UNPAID",
        createdAt: new Date("2026-12-20T10:01:00.000Z"),
      },
    ]);
  });

  it("searches invoice number, customer and Razorpay identifiers with server filters and pagination", async () => {
    const result = await service.search({
      query: "INV-AS/42",
      status: "FAILED",
      from: "2026-12-01",
      to: "2026-12-31",
      page: 3,
      pageSize: 10,
    });

    const orderQuery = mocks.orderFindMany.mock.calls[0]?.[0];
    expect(orderQuery.skip).toBe(20);
    expect(orderQuery.take).toBe(10);
    expect(orderQuery.where.OR).toEqual(
      expect.arrayContaining([
        { paymentStatus: "FAILED" },
        { status: "FAILED" },
      ]),
    );
    expect(orderQuery.where.createdAt).toEqual({
      gte: new Date("2026-12-01T00:00:00.000Z"),
      lt: new Date("2027-01-01T00:00:00.000Z"),
    });
    expect(orderQuery.where.AND[0].OR).toEqual(
      expect.arrayContaining([
        { id: { contains: "INV-AS/42", mode: "insensitive" } },
        { razorpayOrderId: { contains: "INV-AS/42", mode: "insensitive" } },
        { razorpayPaymentId: { contains: "INV-AS/42", mode: "insensitive" } },
        { id: "internal-order-id" },
      ]),
    );
    expect(result.pagination).toEqual({
      page: 3,
      pageSize: 10,
      total: 21,
      totalPages: 3,
    });
    expect(result.items[0]).toMatchObject({
      id: "internal-order-id",
      orderNumber: "INV-AS/42",
      paymentStatus: "PENDING",
      customer: {
        name: "Asha Customer",
        email: "asha@example.test",
        mobile: "+919876543210",
      },
      orderTypes: ["CONSULTATION"],
      automaticReconciliation: {
        attemptCount: 2,
        complete: false,
      },
      paymentAttempts: [{ gatewayPaymentId: "pay_gateway" }],
      reconciliationHistory: [{ action: "PAYMENT_STATUS_CHECK" }],
    });
  });

  it("returns recent orders without a text query and respects the requested status", async () => {
    mocks.invoiceFindMany.mockReset();
    mocks.invoiceFindMany.mockResolvedValue([]);
    const result = await service.search({
      status: "PAID",
      page: 1,
      pageSize: 20,
    });

    expect(mocks.invoiceFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.orderFindMany.mock.calls[0]?.[0].where.OR).toEqual([
      { paymentStatus: "CAPTURED" },
      { status: { in: ["PAID", "FULFILLED"] } },
    ]);
    expect(result.items).toHaveLength(1);
  });
});
