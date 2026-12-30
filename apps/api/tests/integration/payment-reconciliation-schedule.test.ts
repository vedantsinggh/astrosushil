import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  OrderStatus,
  PaymentStatus,
  Role,
  SalePaymentMethod,
} from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";

const mocks = vi.hoisted(() => ({
  fetchRazorpayOrderPayments: vi.fn(),
}));

vi.mock("../../src/services/payment.service", () => ({
  paymentService: {
    fetchRazorpayOrderPayments: mocks.fetchRazorpayOrderPayments,
  },
}));
import { PaymentReconciliationService } from "../../src/modules/payments/payment-reconciliation.service";

const testEmail = `payment-reconcile-${crypto.randomUUID()}@example.test`;
let userId: string;
const orderIds: string[] = [];
const webhookEventIds: string[] = [];

async function createOrder(createdAt = new Date()): Promise<{
  id: string;
  createdAt: Date;
  razorpayOrderId: string;
}> {
  const razorpayOrderId = `order_${crypto.randomUUID().replaceAll("-", "")}`;
  const order = await prisma.order.create({
    data: {
      userId,
      razorpayOrderId,
      amount: 129900,
      currency: "INR",
      paidCurrency: "INR",
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: SalePaymentMethod.RAZORPAY,
      createdAt,
    },
  });
  orderIds.push(order.id);
  return order;
}

describe("persistent bounded automatic payment reconciliation schedule", () => {
  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        email: testEmail,
        fullName: "Reconciliation Schedule Test",
        role: Role.USER,
      },
    });
    userId = user.id;
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = "2020-01-01T00:00:00.000Z";
    mocks.fetchRazorpayOrderPayments.mockResolvedValue([]);
  });

  afterAll(async () => {
    if (webhookEventIds.length) {
      await prisma.webhookEvent.deleteMany({
        where: { eventId: { in: webhookEventIds } },
      });
    }
    if (orderIds.length)
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("schedules the exact 10-minute, 6-hour, and 24-hour checks and persists each attempt", async () => {
    const order = await createOrder(new Date("2040-12-29T10:00:00.000Z"));
    process.env.PAYMENT_RECONCILIATION_START_AT = order.createdAt.toISOString();
    const firstDue = new Date("2040-12-29T10:10:00.000Z");
    const secondDue = new Date("2040-12-29T16:00:00.000Z");
    const finalDue = new Date("2040-12-30T10:00:00.000Z");

    const initiallyScheduled = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(initiallyScheduled.automaticReconciliationNextCheckAt).toEqual(
      firstDue,
    );
    await expect(
      new PaymentReconciliationService().syncOrder(
        order.id,
        "automatic",
        new Date(firstDue.getTime() - 1),
      ),
    ).resolves.toMatchObject({ status: "NOT_ELIGIBLE" });

    await new PaymentReconciliationService().syncOrder(
      order.id,
      "automatic",
      firstDue,
    );
    const afterFirst = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(afterFirst).toMatchObject({
      automaticReconciliationAttemptCount: 1,
      automaticReconciliationComplete: false,
    });
    expect(afterFirst.automaticReconciliationLastCheckedAt).toEqual(firstDue);
    expect(afterFirst.automaticReconciliationNextCheckAt).toEqual(secondDue);

    await new PaymentReconciliationService().syncOrder(
      order.id,
      "automatic",
      secondDue,
    );
    const afterSecond = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(afterSecond.automaticReconciliationAttemptCount).toBe(2);
    expect(afterSecond.automaticReconciliationNextCheckAt).toEqual(finalDue);

    const delayedFinalCheckAt = new Date(finalDue.getTime() + 2 * 60 * 1000);
    await expect(
      new PaymentReconciliationService().reconcileDueOrders(
        delayedFinalCheckAt,
      ),
    ).resolves.toMatchObject({ checked: 1, synced: 0, mismatched: 0 });
    const afterFinal = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(afterFinal).toMatchObject({
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.PENDING,
      automaticReconciliationAttemptCount: 3,
      automaticReconciliationComplete: true,
    });
    expect(afterFinal.automaticReconciliationLastCheckedAt).toEqual(
      delayedFinalCheckAt,
    );
    expect(afterFinal.automaticReconciliationNextCheckAt).toBeNull();

    await expect(
      new PaymentReconciliationService().syncOrder(
        order.id,
        "automatic",
        new Date(delayedFinalCheckAt.getTime() + 1),
      ),
    ).resolves.toMatchObject({ status: "NOT_ELIGIBLE" });
    await expect(
      new PaymentReconciliationService().syncOrder(order.id, "admin"),
    ).resolves.toMatchObject({ status: "NO_CAPTURED_PAYMENT" });
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledTimes(4);
    const afterManualCheck = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(afterManualCheck.automaticReconciliationAttemptCount).toBe(3);
    process.env.PAYMENT_RECONCILIATION_START_AT = "2020-01-01T00:00:00.000Z";
  });

  it("atomically allows only one lookup when workers claim the same due order", async () => {
    const order = await createOrder(new Date("2026-12-29T10:00:00.000Z"));
    const due = new Date("2026-12-29T10:10:00.000Z");
    mocks.fetchRazorpayOrderPayments.mockClear();

    const results = await Promise.all([
      new PaymentReconciliationService().syncOrder(order.id, "automatic", due),
      new PaymentReconciliationService().syncOrder(order.id, "automatic", due),
    ]);

    expect(
      results.filter((result) => result.status === "NO_CAPTURED_PAYMENT"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "NOT_ELIGIBLE"),
    ).toHaveLength(1);
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledTimes(1);
    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(stored.automaticReconciliationAttemptCount).toBe(1);
  });

  it("recovers after downtime with one lookup and skips missed schedule points", async () => {
    const order = await createOrder(new Date("2026-12-29T10:00:00.000Z"));
    const recoveryAt = new Date("2026-12-29T17:00:00.000Z");
    mocks.fetchRazorpayOrderPayments.mockClear();

    await new PaymentReconciliationService().syncOrder(
      order.id,
      "automatic",
      recoveryAt,
    );
    await new PaymentReconciliationService().syncOrder(
      order.id,
      "automatic",
      recoveryAt,
    );

    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(stored.automaticReconciliationAttemptCount).toBe(1);
    expect(stored.automaticReconciliationLastCheckedAt).toEqual(recoveryAt);
    expect(stored.automaticReconciliationNextCheckAt).toEqual(
      new Date("2026-12-30T10:00:00.000Z"),
    );
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledTimes(1);
  });

  it("counts a failed Razorpay lookup and advances the durable schedule", async () => {
    const order = await createOrder(new Date("2026-12-29T10:00:00.000Z"));
    const due = new Date("2026-12-29T10:10:00.000Z");
    mocks.fetchRazorpayOrderPayments.mockRejectedValueOnce(
      new Error("gateway timeout"),
    );

    await expect(
      new PaymentReconciliationService().syncOrder(order.id, "automatic", due),
    ).rejects.toThrow("gateway timeout");
    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(stored.automaticReconciliationAttemptCount).toBe(1);
    expect(stored.automaticReconciliationLastCheckedAt).toEqual(due);
    expect(stored.automaticReconciliationNextCheckAt).toEqual(
      new Date("2026-12-29T16:00:00.000Z"),
    );
  });

  it("stops automatic checks immediately after a captured payment is settled", async () => {
    const order = await createOrder(new Date("2026-12-29T10:00:00.000Z"));
    const due = new Date("2026-12-29T10:10:00.000Z");
    const paymentId = `pay_${crypto.randomUUID().replaceAll("-", "")}`;
    const webhookEventId = `payment-reconciliation:${paymentId}`;
    webhookEventIds.push(webhookEventId);
    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      {
        id: paymentId,
        orderId: order.razorpayOrderId,
        amount: order.amount,
        currency: "INR",
        status: "captured",
        captured: true,
        raw: {
          id: paymentId,
          order_id: order.razorpayOrderId,
          amount: order.amount,
          currency: "INR",
          status: "captured",
          captured: true,
        },
      },
    ]);

    await expect(
      new PaymentReconciliationService().syncOrder(order.id, "automatic", due),
    ).resolves.toMatchObject({ status: "SYNCED", paymentId });
    const settled = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(settled).toMatchObject({
      status: OrderStatus.PAID,
      paymentStatus: PaymentStatus.CAPTURED,
      automaticReconciliationAttemptCount: 1,
      automaticReconciliationComplete: true,
      automaticReconciliationNextCheckAt: null,
    });
    await expect(
      new PaymentReconciliationService().syncOrder(
        order.id,
        "automatic",
        new Date(due.getTime() + 1),
      ),
    ).resolves.toMatchObject({ status: "NOT_ELIGIBLE" });
  });

  it("does not claim a pre-cutoff order and leaves manual verification independent", async () => {
    const order = await createOrder(new Date("2026-12-29T10:00:00.000Z"));
    process.env.PAYMENT_RECONCILIATION_START_AT = "2026-12-29T10:00:00.001Z";
    mocks.fetchRazorpayOrderPayments.mockClear();

    await expect(
      new PaymentReconciliationService().syncOrder(
        order.id,
        "automatic",
        new Date("2026-12-29T10:10:00.000Z"),
      ),
    ).resolves.toMatchObject({ status: "NOT_ELIGIBLE" });
    const untouched = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(untouched.automaticReconciliationAttemptCount).toBe(0);
    expect(mocks.fetchRazorpayOrderPayments).not.toHaveBeenCalled();

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([]);
    await expect(
      new PaymentReconciliationService().syncOrder(order.id, "admin"),
    ).resolves.toMatchObject({
      status: "NO_CAPTURED_PAYMENT",
    });
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledTimes(1);
    process.env.PAYMENT_RECONCILIATION_START_AT = "2020-01-01T00:00:00.000Z";
  });
});
