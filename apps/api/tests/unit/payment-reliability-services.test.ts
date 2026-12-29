import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    order: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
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

vi.mock('../../src/services/prisma.service', () => ({ prisma: mocks.prisma }));
vi.mock('../../src/services/payment.service', () => ({
  paymentService: { fetchRazorpayOrderPayments: mocks.fetchRazorpayOrderPayments },
}));
vi.mock('../../src/modules/webhooks/payment-webhook-worker', () => ({
  paymentWebhookWorker: { enqueueCapturedPayment: mocks.enqueueCapturedPayment },
}));
vi.mock('../../src/services/messaging/outbox.service', () => ({
  outboxService: { enqueue: mocks.outboxEnqueue },
}));
vi.mock('../../src/services/messaging/config', () => ({
  messagingEnv: () => ({ adminEmail: 'payments-admin@example.test', adminPhone: '+919876543210' }),
}));
vi.mock('../../src/services/messaging/templates/whatsapp.templates', () => ({
  whatsappTemplates: {
    ANNOUNCEMENT: ({ name, message }: { name: string; message: string }) => ({
      template: 'ANNOUNCEMENT',
      variables: { name, message },
    }),
  },
}));
vi.mock('../../src/modules/notifications/notification.service', () => ({
  notificationService: { sendNotification: mocks.sendNotification },
}));

import { PaymentReconciliationService } from '../../src/modules/payments/payment-reconciliation.service';
import {
  DailyPaymentReconciliationService,
  PaymentHealthAlertService,
  PaymentHealthService,
} from '../../src/modules/payments/payment-health.service';

const order = {
  id: 'order-1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  paymentMethod: 'RAZORPAY',
  razorpayOrderId: 'order_rzp_1',
  razorpayPaymentId: null,
  amount: 129900,
  paidAmountMinor: null,
  currency: 'INR',
  paidCurrency: 'INR',
  createdAt: new Date('2026-12-29T10:00:00.000Z'),
};

const capturedPayment = {
  id: 'pay_1',
  orderId: 'order_rzp_1',
  amount: 129900,
  currency: 'INR',
  status: 'captured',
  captured: true,
  raw: { id: 'pay_1', order_id: 'order_rzp_1', amount: 129900, currency: 'INR', status: 'captured', captured: true },
};

describe('payment reconciliation safety', () => {
  const service = new PaymentReconciliationService();

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PAYMENT_RECONCILIATION_ENABLED;
    delete process.env.PAYMENT_RECONCILIATION_INTERVAL_MS;
    mocks.prisma.order.findUnique.mockResolvedValue(order);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.fetchRazorpayOrderPayments.mockResolvedValue([capturedPayment]);
    mocks.enqueueCapturedPayment.mockResolvedValue({ status: 'PROCESSED', eventId: 'payment-reconciliation:pay_1' });
  });

  it('keeps automatic reconciliation disabled by default and uses a two-minute interval', async () => {
    expect(service.isAutomaticEnabled()).toBe(false);
    expect(service.intervalMs()).toBe(120_000);
    await expect(service.reconcileDueOrders()).resolves.toEqual({ checked: 0, synced: 0, mismatched: 0 });
    expect(mocks.prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('only enqueues an exact captured payment and does not create or capture a gateway payment', async () => {
    await expect(service.syncOrder('order-1', 'admin')).resolves.toMatchObject({ status: 'SYNCED', paymentId: 'pay_1' });
    expect(mocks.fetchRazorpayOrderPayments).toHaveBeenCalledWith('order_rzp_1');
    expect(mocks.enqueueCapturedPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 'pay_1', status: 'captured' }), true);
  });

  it('refuses an authorized payment and a capture with mismatched financial facts', async () => {
    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([{ ...capturedPayment, status: 'authorized', captured: false }]);
    await expect(service.syncOrder('order-1', 'admin')).resolves.toMatchObject({ status: 'NO_CAPTURED_PAYMENT' });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce([{ ...capturedPayment, amount: 1 }]);
    await expect(service.syncOrder('order-1', 'admin')).resolves.toMatchObject({ status: 'MISMATCH' });
    expect(mocks.enqueueCapturedPayment).not.toHaveBeenCalled();
  });

  it('scans only pending Razorpay orders inside the recent lookback window when enabled', async () => {
    process.env.PAYMENT_RECONCILIATION_ENABLED = 'true';
    await service.reconcileDueOrders(new Date('2026-12-29T12:00:00.000Z'));

    expect(mocks.prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'PENDING',
        paymentStatus: 'PENDING',
        paymentMethod: 'RAZORPAY',
        createdAt: {
          gte: new Date('2026-12-28T12:00:00.000Z'),
          lte: new Date('2026-12-29T11:58:00.000Z'),
        },
      }),
    }));
  });
});

describe('payment health and daily summaries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.outboxEnqueue.mockResolvedValue({ queued: [], duplicates: [] });
    mocks.prisma.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);
    mocks.sendNotification.mockResolvedValue({});
  });

  it('compares captured orders and successful ledger totals per currency and stores mismatches', async () => {
    mocks.prisma.order.findMany.mockResolvedValue([
      { paidCurrency: 'INR', currency: 'INR', paidAmountMinor: 10000, amount: 10000 },
    ]);
    mocks.prisma.paymentTransaction.findMany.mockResolvedValue([
      { currency: 'INR', amountMinor: 9000 },
    ]);
    mocks.prisma.dailyPaymentReconciliation.upsert.mockResolvedValue({});

    const result = await new DailyPaymentReconciliationService().runForDate(new Date('2026-12-29T16:00:00.000Z'));

    expect(result).toEqual({ status: 'MISMATCH', mismatchCount: 1 });
    expect(mocks.prisma.dailyPaymentReconciliation.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: 'MISMATCH', mismatchCount: 1 }),
    }));
    expect(mocks.outboxEnqueue).toHaveBeenCalledTimes(1);
  });

  it('queues deduplicated Admin email, WhatsApp, and in-app alerts through existing providers', async () => {
    await new PaymentHealthAlertService().notifyAdmins('worker-stale-1', 'Worker stale', 'Review worker health.');

    expect(mocks.outboxEnqueue).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ channel: 'EMAIL', audience: 'ADMIN' }),
      expect.objectContaining({ channel: 'WHATSAPP', audience: 'ADMIN' }),
    ]));
    expect(mocks.sendNotification).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'admin-1',
      type: 'SYSTEM',
      idempotencyKey: 'worker-stale-1',
      channels: ['IN_APP'],
    }));
  });

  it('reports heartbeat age and webhook backlog without exposing payment payloads', async () => {
    mocks.prisma.workerHeartbeat.findFirst.mockResolvedValue({
      instanceId: 'worker-1',
      status: 'RUNNING',
      startedAt: new Date('2026-12-29T10:00:00.000Z'),
      lastSeenAt: new Date('2026-12-29T10:01:00.000Z'),
      stoppedAt: null,
    });
    mocks.prisma.webhookEvent.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    mocks.prisma.webhookEvent.findFirst.mockResolvedValue({ createdAt: new Date('2026-12-29T10:00:00.000Z') });
    mocks.prisma.order.count.mockResolvedValue(3);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.prisma.order.findMany.mockResolvedValue([]);
    mocks.prisma.dailyPaymentReconciliation.findFirst.mockResolvedValue(null);

    const health = await new PaymentHealthService().getHealth(new Date('2026-12-29T10:01:30.000Z'));

    expect(health.worker.healthy).toBe(true);
    expect(health.webhookInbox).toMatchObject({ pendingCount: 2, deadCount: 1 });
    expect(health.stalePendingOrderCount).toBe(3);
    expect(health).not.toHaveProperty('payload');
  });
});
