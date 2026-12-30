import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    order: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    $queryRaw: vi.fn(),
    paymentTransaction: { findMany: vi.fn() },
    dailyPaymentReconciliation: { upsert: vi.fn(), findFirst: vi.fn() },
    workerHeartbeat: { findFirst: vi.fn() },
    webhookEvent: { count: vi.fn(), findFirst: vi.fn() },
    user: { findMany: vi.fn() },
  },
  fetchRazorpayOrderPayments: vi.fn(),
  enqueueCapturedPayment: vi.fn(),
  outboxEnqueue: vi.fn(),
  sendNotification: vi.fn(),
}));

vi.mock("../../src/services/prisma.service", () => ({ prisma: mocks.prisma }));
vi.mock("../../src/services/payment.service", () => ({
  paymentService: {
    fetchRazorpayOrderPayments: mocks.fetchRazorpayOrderPayments,
  },
}));
vi.mock("../../src/modules/webhooks/payment-webhook-worker", () => ({
  paymentWebhookWorker: {
    enqueueCapturedPayment: mocks.enqueueCapturedPayment,
  },
}));
vi.mock("../../src/services/messaging/outbox.service", () => ({
  outboxService: { enqueue: mocks.outboxEnqueue },
}));
vi.mock("../../src/services/messaging/config", () => ({
  messagingEnv: () => ({
    adminEmail: "payments-admin@example.test",
    adminPhone: "+919876543210",
  }),
}));
vi.mock("../../src/services/messaging/templates/whatsapp.templates", () => ({
  whatsappTemplates: {
    ANNOUNCEMENT: ({ name, message }: { name: string; message: string }) => ({
      template: "ANNOUNCEMENT",
      variables: { name, message },
    }),
  },
}));
vi.mock("../../src/modules/notifications/notification.service", () => ({
  notificationService: { sendNotification: mocks.sendNotification },
}));

import {
  PaymentReconciliationScheduler,
  PaymentReconciliationService,
} from "../../src/modules/payments/payment-reconciliation.service";
import {
  DailyPaymentReconciliationService,
  PaymentHealthAlertService,
  PaymentHealthService,
} from "../../src/modules/payments/payment-health.service";

const order = {
  id: "order-1",
  status: "PENDING",
  paymentStatus: "PENDING",
  paymentMethod: "RAZORPAY",
  razorpayOrderId: "order_rzp_1",
  razorpayPaymentId: null,
  amount: 129900,
  paidAmountMinor: null,
  currency: "INR",
  paidCurrency: "INR",
  createdAt: new Date("2026-12-29T10:00:00.000Z"),
};

const capturedPayment = {
  id: "pay_1",
  orderId: "order_rzp_1",
  amount: 129900,
  currency: "INR",
  status: "captured",
  captured: true,
  raw: {
    id: "pay_1",
    order_id: "order_rzp_1",
    amount: 129900,
    currency: "INR",
    status: "captured",
    captured: true,
  },
};

describe("payment reconciliation safety", () => {
  const service = new PaymentReconciliationService();

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PAYMENT_RECONCILIATION_ENABLED;
    delete process.env.PAYMENT_RECONCILIATION_START_AT;
    delete process.env.PAYMENT_RECONCILIATION_INTERVAL_MS;
    delete process.env.PAYMENT_RECONCILIATION_LOOKBACK_HOURS;
    delete process.env.PAYMENT_RECONCILIATION_BATCH_SIZE;
    mocks.prisma.order.findUnique.mockResolvedValue(order);
    mocks.prisma.$queryRaw.mockResolvedValue([order]);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.prisma.order.count.mockResolvedValue(100);
    mocks.fetchRazorpayOrderPayments.mockResolvedValue([capturedPayment]);
    mocks.enqueueCapturedPayment.mockResolvedValue({
      status: "PROCESSED",
      eventId: "payment-reconciliation:pay_1",
    });
  });

  it("keeps automatic reconciliation disabled by default and uses a two-minute interval", async () => {
    expect(service.isAutomaticEnabled()).toBe(false);
    expect(service.intervalMs()).toBe(120_000);
    await expect(service.reconcileDueOrders()).resolves.toEqual({
      checked: 0,
      synced: 0,
      mismatched: 0,
    });
    expect(mocks.prisma.order.findMany).not.toHaveBeenCalled();
  });

  it("only enqueues an exact captured payment and does not create or capture a gateway payment", async () => {
    await expect(service.syncOrder("order-1", "admin")).resolves.toMatchObject({
      status: "SYNCED",
      paymentId: "pay_1",
    });
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledWith(
      "order_rzp_1",
    );
    expect(mocks.enqueueCapturedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: "pay_1", status: "captured" }),
      true,
    );
  });

  it("checks gateway status without synchronization, returning exact capture, unpaid, mismatch, and failure states", async () => {
    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([capturedPayment]);
    await expect(
      service.checkOrderStatus("order-1"),
    ).resolves.toMatchObject({ status: "CAPTURED", paymentId: "pay_1" });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      { ...capturedPayment, status: "authorized", captured: false },
    ]);
    await expect(
      service.checkOrderStatus("order-1"),
    ).resolves.toMatchObject({ status: "UNPAID" });

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      { ...capturedPayment, amount: capturedPayment.amount + 1 },
    ]);
    await expect(
      service.checkOrderStatus("order-1"),
    ).resolves.toMatchObject({ status: "MISMATCH" });

    mocks.fetchRazorpayOrderPayments.mockRejectedValueOnce(
      new Error("Razorpay timeout"),
    );
    await expect(
      service.checkOrderStatus("order-1"),
    ).resolves.toMatchObject({ status: "VERIFICATION_FAILED" });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();
  });

  it("reports already settled without contacting Razorpay", async () => {
    mocks.prisma.order.findUnique.mockResolvedValueOnce({
      ...order,
      status: "PAID",
      paymentStatus: "CAPTURED",
      razorpayPaymentId: "pay_existing",
    });

    await expect(
      service.checkOrderStatus("order-1"),
    ).resolves.toMatchObject({
      status: "ALREADY_SETTLED",
      paymentId: "pay_existing",
    });
    expect(mocks.fetchRazorpayOrderPayments).not.toHaveBeenCalled();
  });

  it("refuses an authorized payment and a capture with mismatched financial facts", async () => {
    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      { ...capturedPayment, status: "authorized", captured: false },
    ]);
    await expect(service.syncOrder("order-1", "admin")).resolves.toMatchObject({
      status: "NO_CAPTURED_PAYMENT",
    });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      { ...capturedPayment, amount: 1 },
    ]);
    await expect(service.syncOrder("order-1", "admin")).resolves.toMatchObject({
      status: "MISMATCH",
    });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();
  });

  it("fails closed for automatic runs and syncs when the UTC cutoff is missing or invalid", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    const invalidCutoffs = [
      undefined,
      "",
      "not-a-date",
      "2026-12-29T11:00:00+05:30",
      "2026-02-30T00:00:00.000Z",
    ];

    for (const cutoff of invalidCutoffs) {
      if (cutoff === undefined)
        delete process.env.PAYMENT_RECONCILIATION_START_AT;
      else process.env.PAYMENT_RECONCILIATION_START_AT = cutoff;

      await expect(service.reconcileDueOrders()).resolves.toEqual({
        checked: 0,
        synced: 0,
        mismatched: 0,
      });
      await expect(
        service.syncOrder("order-1", "automatic"),
      ).resolves.toMatchObject({
        status: "NOT_ELIGIBLE",
      });
    }

    expect(mocks.prisma.order.count).not.toHaveBeenCalled();
    expect(mocks.prisma.order.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.$queryRaw).not.toHaveBeenCalled();
    expect(mocks.fetchRazorpayOrderPayments).not.toHaveBeenCalled();
  });

  it("does not automatically inspect an order created before the configured cutoff", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = "2026-12-29T11:00:00.000Z";
    mocks.prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(
      service.syncOrder("order-1", "automatic"),
    ).resolves.toMatchObject({
      status: "NOT_ELIGIBLE",
    });

    expect(mocks.prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(mocks.fetchRazorpayOrderPayments).not.toHaveBeenCalled();
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();
  });

  it("allows an exact-cutoff captured payment and leaves manual Verify & Sync independent of the cutoff", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = order.createdAt.toISOString();

    await expect(
      service.syncOrder("order-1", "automatic"),
    ).resolves.toMatchObject({
      status: "SYNCED",
      paymentId: "pay_1",
    });
    expect(mocks.enqueueCapturedPayment).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "pay_1", status: "captured" }),
      false,
    );

    delete process.env.PAYMENT_RECONCILIATION_START_AT;
    await expect(service.syncOrder("order-1", "admin")).resolves.toMatchObject({
      status: "SYNCED",
      paymentId: "pay_1",
    });
    expect(mocks.enqueueCapturedPayment).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "pay_1", status: "captured" }),
      true,
    );
  });

  it("does not enqueue an unpaid order during automatic reconciliation", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = order.createdAt.toISOString();
    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([
      { ...capturedPayment, status: "authorized", captured: false },
    ]);

    await expect(
      service.syncOrder("order-1", "automatic"),
    ).resolves.toMatchObject({
      status: "NO_CAPTURED_PAYMENT",
    });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();
  });

  it("reads the same persisted runtime cutoff after the reconciliation service is recreated", () => {
    const cutoff = "2026-12-30T12:34:56.789Z";
    process.env.PAYMENT_RECONCILIATION_START_AT = cutoff;

    const beforeRestart = new PaymentReconciliationService().automaticStartAt();
    const afterRestart = new PaymentReconciliationService().automaticStartAt();

    expect(beforeRestart?.toISOString()).toBe(cutoff);
    expect(afterRestart?.toISOString()).toBe(cutoff);
  });

  it("scans only due pending Razorpay orders after the configured cutoff", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = "2026-12-29T11:00:00.000Z";
    await service.reconcileDueOrders(new Date("2026-12-29T12:00:00.000Z"));

    expect(mocks.prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "PENDING",
          paymentStatus: "PENDING",
          paymentMethod: "RAZORPAY",
          automaticReconciliationComplete: false,
          automaticReconciliationAttemptCount: { lt: 3 },
          automaticReconciliationNextCheckAt: {
            lte: new Date("2026-12-29T12:00:00.000Z"),
          },
          createdAt: { gte: new Date("2026-12-29T11:00:00.000Z") },
        }),
      }),
    );

    process.env.PAYMENT_RECONCILIATION_START_AT = "2026-12-28T11:00:00.000Z";
    await service.reconcileDueOrders(new Date("2026-12-29T12:00:00.000Z"));

    expect(
      mocks.prisma.order.findMany.mock.calls[1]?.[0].where.createdAt,
    ).toEqual({
      gte: new Date("2026-12-28T11:00:00.000Z"),
    });
  });

  it("orders eligible work by due time in bounded batches", async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = "true";
    process.env.PAYMENT_RECONCILIATION_START_AT = "2026-12-29T00:00:00.000Z";
    process.env.PAYMENT_RECONCILIATION_BATCH_SIZE = "50";
    const firstRun = new Date("2026-12-29T12:00:00.000Z");

    await service.reconcileDueOrders(firstRun);
    await service.reconcileDueOrders(new Date(firstRun.getTime() + 120_000));

    const firstQuery = mocks.prisma.order.findMany.mock.calls[0]?.[0];
    expect(firstQuery?.take).toBe(50);
    expect(firstQuery?.orderBy).toEqual([
      { automaticReconciliationNextCheckAt: "asc" },
      { createdAt: "asc" },
      { id: "asc" },
    ]);
  });

  it("contains scheduler-level failures and can run again without crashing the worker", async () => {
    const reconcileDueOrders = vi
      .fn()
      .mockRejectedValue(new Error("database unavailable"));
    const scheduler = new PaymentReconciliationScheduler({
      isAutomaticEnabled: () => true,
      automaticStartAt: () => new Date("2026-12-29T00:00:00.000Z"),
      intervalMs: () => 120_000,
      reconcileDueOrders,
    } as unknown as PaymentReconciliationService);

    await expect(scheduler.run()).resolves.toBeNull();
    await expect(scheduler.run()).resolves.toBeNull();
    expect(reconcileDueOrders).toHaveBeenCalledTimes(2);
  });
});

describe("payment health and daily summaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PAYMENT_RECONCILIATION_ENABLED;
    delete process.env.PAYMENT_RECONCILIATION_START_AT;
    mocks.outboxEnqueue.mockResolvedValue({ queued: [], duplicates: [] });
    mocks.prisma.user.findMany.mockResolvedValue([{ id: "admin-1" }]);
    mocks.sendNotification.mockResolvedValue({});
  });

  it("compares captured orders and successful ledger totals per currency and stores mismatches", async () => {
    mocks.prisma.order.findMany.mockResolvedValue([
      {
        paidCurrency: "INR",
        currency: "INR",
        paidAmountMinor: 10000,
        amount: 10000,
      },
    ]);
    mocks.prisma.paymentTransaction.findMany.mockResolvedValue([
      { currency: "INR", amountMinor: 9000 },
    ]);
    mocks.prisma.dailyPaymentReconciliation.upsert.mockResolvedValue({});

    const result = await new DailyPaymentReconciliationService().runForDate(
      new Date("2026-12-29T16:00:00.000Z"),
    );

    expect(result).toEqual({ status: "MISMATCH", mismatchCount: 1 });
    expect(mocks.prisma.dailyPaymentReconciliation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: "MISMATCH",
          mismatchCount: 1,
        }),
      }),
    );
    expect(mocks.outboxEnqueue).toHaveBeenCalledTimes(1);
  });

  it("queues deduplicated Admin email, WhatsApp, and in-app alerts through existing providers", async () => {
    await new PaymentHealthAlertService().notifyAdmins(
      "worker-stale-1",
      "Worker stale",
      "Review worker health.",
    );

    expect(mocks.outboxEnqueue).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ channel: "EMAIL", audience: "ADMIN" }),
        expect.objectContaining({ channel: "WHATSAPP", audience: "ADMIN" }),
      ]),
    );
    expect(mocks.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-1",
        type: "SYSTEM",
        idempotencyKey: "worker-stale-1",
        channels: ["IN_APP"],
      }),
    );
  });

  it("reports heartbeat age and webhook backlog without exposing payment payloads", async () => {
    mocks.prisma.workerHeartbeat.findFirst.mockResolvedValue({
      instanceId: "worker-1",
      status: "RUNNING",
      startedAt: new Date("2026-12-29T10:00:00.000Z"),
      lastSeenAt: new Date("2026-12-29T10:01:00.000Z"),
      stoppedAt: null,
    });
    mocks.prisma.webhookEvent.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1);
    mocks.prisma.webhookEvent.findFirst.mockResolvedValue({
      createdAt: new Date("2026-12-29T10:00:00.000Z"),
    });
    mocks.prisma.order.count.mockResolvedValue(3);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.prisma.dailyPaymentReconciliation.findFirst.mockResolvedValue(null);

    const health = await new PaymentHealthService().getHealth(
      new Date("2026-12-29T10:01:30.000Z"),
    );

    expect(health.worker.healthy).toBe(true);
    expect(health.webhookInbox).toMatchObject({
      pendingCount: 2,
      deadCount: 1,
    });
    expect(health.stalePendingOrderCount).toBe(3);
    expect(health).not.toHaveProperty("payload");
    expect(health.automaticReconciliationEnabled).toBe(false);
  });
});
