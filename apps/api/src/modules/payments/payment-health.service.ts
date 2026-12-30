import {
  LedgerTransactionStatus,
  PaymentStatus,
  Prisma,
  SalePaymentMethod,
} from '@prisma/client';
import { prisma } from '../../services/prisma.service';
import { outboxService } from '../../services/messaging/outbox.service';
import { messagingEnv } from '../../services/messaging/config';
import { whatsappTemplates } from '../../services/messaging/templates/whatsapp.templates';
import type { NewOutboundMessage } from '../../services/messaging/outbox.service';
import { notificationService } from '../notifications/notification.service';
import { paymentReconciliationService } from './payment-reconciliation.service';
import { logger } from '../../utils/logger';

const WORKER_STALE_AFTER_MS = 90_000;
const HEALTH_CHECK_INTERVAL_MS = 60_000;
const DAILY_RECONCILIATION_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface CurrencyTotals {
  currency: string;
  orderCount: number;
  orderAmountMinor: number;
  ledgerCount: number;
  ledgerAmountMinor: number;
  differenceMinor: number;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function utcDay(date: Date): { start: Date; end: Date; businessDate: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end, businessDate: start };
}

export class PaymentHealthAlertService {
  public async notifyAdmins(key: string, title: string, body: string): Promise<void> {
    const env = messagingEnv();
    const outbound: NewOutboundMessage[] = [];
    const safeTitle = title.slice(0, 180);
    const safeBody = body.slice(0, 1000);

    if (env.adminEmail) {
      outbound.push({
        event: 'payment-health-alert',
        entityKey: key,
        entityId: key,
        audience: 'ADMIN' as const,
        channel: 'EMAIL' as const,
        recipient: env.adminEmail,
        payload: {
          kind: 'email' as const,
          subject: safeTitle,
          text: safeBody,
          html: `<div><h2>${escapeHtml(safeTitle)}</h2><p>${escapeHtml(safeBody)}</p></div>`,
        },
      });
    }

    if (env.adminPhone) {
      outbound.push({
        event: 'payment-health-alert',
        entityKey: key,
        entityId: key,
        audience: 'ADMIN' as const,
        channel: 'WHATSAPP' as const,
        recipient: env.adminPhone,
        payload: {
          kind: 'whatsapp' as const,
          ...whatsappTemplates.ANNOUNCEMENT({ name: 'Admin', message: `${safeTitle}: ${safeBody}` }),
        },
      });
    }

    try {
      if (outbound.length > 0) await outboxService.enqueue(outbound);
      const admins = await prisma.user.findMany({
        where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
        select: { id: true },
      });
      await Promise.all(admins.map((admin) => notificationService.sendNotification({
        userId: admin.id,
        type: 'SYSTEM',
        entityId: key,
        idempotencyKey: key,
        route: 'OPEN_PAYMENTS',
        customTitle: safeTitle,
        customBody: safeBody,
        channels: ['IN_APP'],
        websiteChannels: false,
      })));
    } catch (error) {
      logger.error({ alertKey: key, error: error instanceof Error ? error.message : String(error) }, '[PaymentHealth] Admin alert delivery could not be queued');
    }
  }
}

export class DailyPaymentReconciliationService {
  public async runForDate(date: Date): Promise<{ status: 'MATCHED' | 'MISMATCH'; mismatchCount: number }> {
    const { start, end, businessDate } = utcDay(date);
    const [orders, ledgerRows] = await Promise.all([
      prisma.order.findMany({
        where: {
          paymentStatus: PaymentStatus.CAPTURED,
          paymentMethod: SalePaymentMethod.RAZORPAY,
          paidAt: { gte: start, lt: end },
        },
        select: { paidCurrency: true, currency: true, paidAmountMinor: true, amount: true },
      }),
      prisma.paymentTransaction.findMany({
        where: {
          status: LedgerTransactionStatus.SUCCESS,
          method: SalePaymentMethod.RAZORPAY,
          orderId: { not: null },
          updatedAt: { gte: start, lt: end },
        },
        select: { currency: true, amountMinor: true },
      }),
    ]);

    const totals = new Map<string, CurrencyTotals>();
    const forCurrency = (currency: string): CurrencyTotals => {
      const key = currency.toUpperCase();
      const existing = totals.get(key);
      if (existing) return existing;
      const created: CurrencyTotals = {
        currency: key,
        orderCount: 0,
        orderAmountMinor: 0,
        ledgerCount: 0,
        ledgerAmountMinor: 0,
        differenceMinor: 0,
      };
      totals.set(key, created);
      return created;
    };

    for (const order of orders) {
      const total = forCurrency(order.paidCurrency || order.currency);
      total.orderCount += 1;
      total.orderAmountMinor += order.paidAmountMinor ?? order.amount;
    }
    for (const row of ledgerRows) {
      const total = forCurrency(row.currency);
      total.ledgerCount += 1;
      total.ledgerAmountMinor += row.amountMinor;
    }

    let mismatchCount = 0;
    for (const total of totals.values()) {
      total.differenceMinor = total.orderAmountMinor - total.ledgerAmountMinor;
      if (total.orderCount !== total.ledgerCount || total.differenceMinor !== 0) mismatchCount += 1;
    }

    const status = mismatchCount === 0 ? 'MATCHED' : 'MISMATCH';
    const currencyTotals = [...totals.values()];
    await prisma.dailyPaymentReconciliation.upsert({
      where: { businessDate },
      create: {
        businessDate,
        status,
        orderCount: orders.length,
        ledgerCount: ledgerRows.length,
        mismatchCount,
        currencyTotals: currencyTotals as unknown as Prisma.InputJsonValue,
      },
      update: {
        status,
        orderCount: orders.length,
        ledgerCount: ledgerRows.length,
        mismatchCount,
        currencyTotals: currencyTotals as unknown as Prisma.InputJsonValue,
        generatedAt: new Date(),
      },
    });

    if (mismatchCount > 0) {
      await paymentHealthAlertService.notifyAdmins(
        `daily-payment-reconciliation:${businessDate.toISOString().slice(0, 10)}`,
        'Daily payment reconciliation needs review',
        `${mismatchCount} currency totals differed between captured orders and successful ledger entries for ${businessDate.toISOString().slice(0, 10)}. Review the Payment Health dashboard.`,
      );
    }

    return { status, mismatchCount };
  }
}

export class PaymentHealthService {
  public async getHealth(now = new Date()) {
    const staleBefore = new Date(now.getTime() - WORKER_STALE_AFTER_MS);
    const [heartbeat, pendingWebhooks, deadWebhooks, oldestPendingWebhook, stalePendingOrders, stalePendingOrderRows, latestSummary] = await Promise.all([
      prisma.workerHeartbeat.findFirst({
        where: { workerName: 'api-background-worker' },
        orderBy: { lastSeenAt: 'desc' },
        select: { instanceId: true, status: true, startedAt: true, lastSeenAt: true, stoppedAt: true },
      }),
      prisma.webhookEvent.count({ where: { status: { in: ['RECEIVED', 'PROCESSING', 'FAILED'] } } }),
      prisma.webhookEvent.count({ where: { status: 'DEAD' } }),
      prisma.webhookEvent.findFirst({
        where: { status: { in: ['RECEIVED', 'PROCESSING', 'FAILED'] } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      prisma.order.count({
        where: {
          status: 'PENDING',
          paymentStatus: PaymentStatus.PENDING,
          createdAt: { lte: new Date(now.getTime() - 120_000) },
        },
      }),
      prisma.order.findMany({
        where: {
          status: 'PENDING',
          paymentStatus: PaymentStatus.PENDING,
          createdAt: { lte: new Date(now.getTime() - 120_000) },
        },
        orderBy: { createdAt: 'asc' },
        take: 50,
        select: { id: true, razorpayOrderId: true, amount: true, currency: true, createdAt: true },
      }),
      prisma.dailyPaymentReconciliation.findFirst({ orderBy: { businessDate: 'desc' } }),
    ]);

    return {
      generatedAt: now.toISOString(),
      worker: {
        status: heartbeat?.status ?? 'MISSING',
        healthy: Boolean(heartbeat && heartbeat.status === 'RUNNING' && heartbeat.lastSeenAt >= staleBefore),
        instanceId: heartbeat?.instanceId ?? null,
        startedAt: heartbeat?.startedAt ?? null,
        lastSeenAt: heartbeat?.lastSeenAt ?? null,
        stoppedAt: heartbeat?.stoppedAt ?? null,
      },
      webhookInbox: {
        pendingCount: pendingWebhooks,
        deadCount: deadWebhooks,
        oldestPendingAt: oldestPendingWebhook?.createdAt ?? null,
      },
      stalePendingOrderCount: stalePendingOrders,
      stalePendingOrders: stalePendingOrderRows,
      latestDailyReconciliation: latestSummary,
      automaticReconciliationEnabled:
        paymentReconciliationService.isAutomaticEnabled() &&
        Boolean(paymentReconciliationService.automaticStartAt()),
    };
  }

  public async alertIfWorkerStale(now = new Date()): Promise<void> {
    const health = await this.getHealth(now);
    if (health.worker.healthy) return;
    const alertKey = health.worker.instanceId
      ? `payment-worker-stale:${health.worker.instanceId}`
      : 'payment-worker-missing';
    await paymentHealthAlertService.notifyAdmins(
      alertKey,
      'Payment worker heartbeat is stale',
      'The background worker heartbeat is missing or older than 90 seconds. Webhook retries and scheduled payment checks may be delayed. Review the Payment Health dashboard.',
    );
  }
}

export class PaymentHealthMonitorScheduler {
  private timer: NodeJS.Timeout | null = null;

  public constructor(private readonly health = paymentHealthService) {}

  public start(): void {
    if (process.env.PAYMENT_ADMIN_ALERTS_ENABLED?.trim().toLowerCase() !== 'true' || this.timer) return;
    this.timer = setInterval(() => void this.run(), HEALTH_CHECK_INTERVAL_MS);
    this.timer.unref?.();
    void this.run();
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async run(): Promise<void> {
    if (process.env.PAYMENT_ADMIN_ALERTS_ENABLED?.trim().toLowerCase() !== 'true') return;
    try {
      await this.health.alertIfWorkerStale();
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, '[PaymentHealth] Worker alert check failed');
    }
  }
}

export class DailyPaymentReconciliationScheduler {
  private timer: NodeJS.Timeout | null = null;

  public constructor(private readonly service = dailyPaymentReconciliationService) {}

  public start(): void {
    if (process.env.PAYMENT_DAILY_RECONCILIATION_ENABLED?.trim().toLowerCase() !== 'true' || this.timer) return;
    void this.runPreviousUtcDay();
    this.timer = setInterval(() => void this.runPreviousUtcDay(), DAILY_RECONCILIATION_INTERVAL_MS);
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async runPreviousUtcDay(now = new Date()): Promise<void> {
    if (process.env.PAYMENT_DAILY_RECONCILIATION_ENABLED?.trim().toLowerCase() !== 'true') return;
    const previousDay = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    try {
      await this.service.runForDate(previousDay);
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, '[PaymentHealth] Daily reconciliation failed');
    }
  }
}

export const paymentHealthAlertService = new PaymentHealthAlertService();
export const dailyPaymentReconciliationService = new DailyPaymentReconciliationService();
export const paymentHealthService = new PaymentHealthService();
export const paymentHealthMonitorScheduler = new PaymentHealthMonitorScheduler();
export const dailyPaymentReconciliationScheduler = new DailyPaymentReconciliationScheduler();
