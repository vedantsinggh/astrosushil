import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  SalePaymentMethod,
} from "@prisma/client";
import { NotFoundError } from "../../errors/app-error";
import {
  paymentService,
  RazorpayPaymentResult,
} from "../../services/payment.service";
import { prisma } from "../../services/prisma.service";
import { logger } from "../../utils/logger";
import { paymentWebhookWorker } from "../webhooks/payment-webhook-worker";

const DEFAULT_INTERVAL_MS = 120_000;
const DEFAULT_LOOKBACK_HOURS = 24;
const DEFAULT_BATCH_SIZE = 50;
const UTC_ISO_TIMESTAMP_PATTERN =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/;

export interface PaymentSyncResult {
  status:
    | "SYNCED"
    | "ALREADY_SETTLED"
    | "NO_CAPTURED_PAYMENT"
    | "MISMATCH"
    | "NOT_ELIGIBLE";
  orderId: string;
  paymentId?: string;
  webhookEventId?: string;
}

export interface PaymentStatusCheckResult {
  status:
    | "CAPTURED"
    | "UNPAID"
    | "ALREADY_SETTLED"
    | "MISMATCH"
    | "VERIFICATION_FAILED";
  orderId: string;
  paymentId?: string;
  paymentStatus?: PaymentStatus;
}

type ReconciliationOrder = {
  id: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: SalePaymentMethod;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amount: number;
  paidAmountMinor: number | null;
  currency: string;
  paidCurrency: string;
  createdAt: Date;
};

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseUtcIsoTimestamp(value: string | undefined): Date | null {
  if (!value) return null;

  const match = UTC_ISO_TIMESTAMP_PATTERN.exec(value.trim());
  if (!match) return null;

  const fraction = (match[2] ?? "").padEnd(3, "0");
  const canonicalValue = `${match[1]}.${fraction}Z`;
  const timestamp = new Date(value);

  if (!Number.isFinite(timestamp.getTime())) return null;
  if (timestamp.toISOString() !== canonicalValue) return null;

  return timestamp;
}

function exactCaptureForOrder(
  payments: RazorpayPaymentResult[],
  order: {
    razorpayOrderId: string;
    razorpayPaymentId: string | null;
    paidAmountMinor: number | null;
    amount: number;
    paidCurrency: string;
    currency: string;
  },
): RazorpayPaymentResult | null {
  const expectedAmount = order.paidAmountMinor ?? order.amount;
  const expectedCurrency = (order.paidCurrency || order.currency).toUpperCase();
  const captures = payments.filter(
    (payment) => payment.status === "captured" && payment.captured === true,
  );

  if (order.razorpayPaymentId) {
    const matchingId = captures.filter(
      (payment) => payment.id === order.razorpayPaymentId,
    );
    return (
      matchingId.find(
        (payment) =>
          payment.orderId === order.razorpayOrderId &&
          payment.amount === expectedAmount &&
          payment.currency.toUpperCase() === expectedCurrency,
      ) ?? null
    );
  }

  const exactCaptures = captures.filter(
    (payment) =>
      payment.orderId === order.razorpayOrderId &&
      payment.amount === expectedAmount &&
      payment.currency.toUpperCase() === expectedCurrency,
  );

  return exactCaptures.length === 1 ? exactCaptures[0] : null;
}

export class PaymentReconciliationService {
  public isAutomaticEnabled(): boolean {
    return (
      process.env.PAYMENT_RECONCILIATION_ENABLED?.trim().toLowerCase() ===
      "true"
    );
  }

  public intervalMs(): number {
    return positiveInteger(
      process.env.PAYMENT_RECONCILIATION_INTERVAL_MS,
      DEFAULT_INTERVAL_MS,
    );
  }

  public automaticStartAt(): Date | null {
    return parseUtcIsoTimestamp(process.env.PAYMENT_RECONCILIATION_START_AT);
  }

  /** Reads gateway state only. It never changes an order or enqueues a webhook. */
  public async checkOrderStatus(
    orderId: string,
  ): Promise<PaymentStatusCheckResult> {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundError("Order not found");

    if (
      order.status === OrderStatus.PAID ||
      order.status === OrderStatus.FULFILLED ||
      order.paymentStatus === PaymentStatus.CAPTURED
    ) {
      return {
        status: "ALREADY_SETTLED",
        orderId,
        paymentId: order.razorpayPaymentId ?? undefined,
        paymentStatus: order.paymentStatus,
      };
    }

    if (order.paymentMethod !== SalePaymentMethod.RAZORPAY) {
      return { status: "VERIFICATION_FAILED", orderId };
    }

    let payments: RazorpayPaymentResult[] | null;
    try {
      payments = await paymentService.fetchRazorpayOrderPayments(
        order.razorpayOrderId,
      );
    } catch {
      return { status: "VERIFICATION_FAILED", orderId };
    }

    if (!payments?.length) return { status: "UNPAID", orderId };

    const captured = exactCaptureForOrder(payments, order);
    if (captured) {
      return { status: "CAPTURED", orderId, paymentId: captured.id };
    }

    const hasCapture = payments.some(
      (payment) => payment.status === "captured" || payment.captured,
    );
    return { status: hasCapture ? "MISMATCH" : "UNPAID", orderId };
  }

  public async syncOrder(
    orderId: string,
    source: "automatic" | "admin",
    now = new Date(),
  ): Promise<PaymentSyncResult> {
    const automaticStartAt =
      source === "automatic" ? this.automaticStartAt() : null;
    if (
      source === "automatic" &&
      (!this.isAutomaticEnabled() || !automaticStartAt)
    ) {
      return { status: "NOT_ELIGIBLE", orderId };
    }

    const order =
      source === "automatic"
        ? await this.claimAutomaticAttempt(orderId, automaticStartAt!, now)
        : await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      if (source === "automatic") {
        return { status: "NOT_ELIGIBLE", orderId };
      }
      throw new NotFoundError("Order not found");
    }

    if (automaticStartAt && order.createdAt < automaticStartAt) {
      return { status: "NOT_ELIGIBLE", orderId };
    }

    if (
      order.status === OrderStatus.PAID ||
      order.status === OrderStatus.FULFILLED ||
      order.paymentStatus === PaymentStatus.CAPTURED
    ) {
      return { status: "ALREADY_SETTLED", orderId };
    }
    if (
      order.paymentMethod !== SalePaymentMethod.RAZORPAY ||
      (order.status !== OrderStatus.PENDING &&
        order.status !== OrderStatus.FAILED)
    ) {
      return { status: "NOT_ELIGIBLE", orderId };
    }

    const payments = await paymentService.fetchRazorpayOrderPayments(
      order.razorpayOrderId,
    );
    if (!payments || payments.length === 0)
      return { status: "NO_CAPTURED_PAYMENT", orderId };

    const captured = exactCaptureForOrder(payments, order);
    if (!captured) {
      const hasCapture = payments.some(
        (payment) => payment.status === "captured" || payment.captured,
      );
      return {
        status: hasCapture ? "MISMATCH" : "NO_CAPTURED_PAYMENT",
        orderId,
      };
    }

    const entity = {
      ...captured.raw,
      id: captured.id,
      order_id: captured.orderId,
      amount: captured.amount,
      currency: captured.currency,
      status: captured.status,
      captured: captured.captured,
    };
    const result = await paymentWebhookWorker.enqueueCapturedPayment(
      entity,
      source === "admin",
    );
    if (result.status !== "PROCESSED") {
      logger.warn(
        { orderId, eventId: result.eventId, status: result.status },
        "[PaymentReconciliation] Capture is durably queued but not yet settled",
      );
      return {
        status: "NOT_ELIGIBLE",
        orderId,
        paymentId: captured.id,
        webhookEventId: result.eventId,
      };
    }

    return {
      status: "SYNCED",
      orderId,
      paymentId: captured.id,
      webhookEventId: result.eventId,
    };
  }

  public async reconcileDueOrders(
    now = new Date(),
  ): Promise<{ checked: number; synced: number; mismatched: number }> {
    if (!this.isAutomaticEnabled())
      return { checked: 0, synced: 0, mismatched: 0 };

    const automaticStartAt = this.automaticStartAt();
    if (!automaticStartAt) {
      logger.warn(
        "[PaymentReconciliation] Automatic reconciliation is fail-closed because PAYMENT_RECONCILIATION_START_AT is missing or invalid",
      );
      return { checked: 0, synced: 0, mismatched: 0 };
    }

    const batchSize = positiveInteger(
      process.env.PAYMENT_RECONCILIATION_BATCH_SIZE,
      DEFAULT_BATCH_SIZE,
    );
    const lookbackHours = positiveInteger(
      process.env.PAYMENT_RECONCILIATION_LOOKBACK_HOURS,
      DEFAULT_LOOKBACK_HOURS,
    );
    const lookbackStartAt = new Date(
      now.getTime() - lookbackHours * 60 * 60 * 1000,
    );
    const finalScheduleBoundary = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const where = {
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: SalePaymentMethod.RAZORPAY,
      automaticReconciliationComplete: false,
      automaticReconciliationAttemptCount: { lt: 3 },
      automaticReconciliationNextCheckAt: { lte: now },
      createdAt: { gte: automaticStartAt },
      OR: [
        { createdAt: { gte: lookbackStartAt } },
        { automaticReconciliationAttemptCount: { gt: 0 } },
        { createdAt: { lte: finalScheduleBoundary } },
      ],
    };
    const orders = await prisma.order.findMany({
      where,
      orderBy: [
        { automaticReconciliationNextCheckAt: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      take: batchSize,
      select: { id: true },
    });

    let synced = 0;
    let mismatched = 0;
    for (const order of orders) {
      try {
        const result = await this.syncOrder(order.id, "automatic", now);
        if (result.status === "SYNCED") synced += 1;
        if (result.status === "MISMATCH") mismatched += 1;
      } catch (error) {
        logger.error(
          {
            orderId: order.id,
            error: error instanceof Error ? error.message : String(error),
          },
          "[PaymentReconciliation] Order sync failed",
        );
      }
    }

    return { checked: orders.length, synced, mismatched };
  }

  /**
   * Claims one persisted check before contacting Razorpay. The database update is the
   * cross-worker mutex: only one instance can move a due row forward and increment its
   * attempt count. Missed schedule points are skipped, so downtime never causes a burst.
   */
  private async claimAutomaticAttempt(
    orderId: string,
    cutoff: Date,
    now: Date,
  ): Promise<ReconciliationOrder | null> {
    const claimed = await prisma.$queryRaw<ReconciliationOrder[]>(Prisma.sql`
      UPDATE "orders"
      SET
        "automaticReconciliationAttemptCount" = "automaticReconciliationAttemptCount" + 1,
        "automaticReconciliationLastCheckedAt" = ${now},
        "automaticReconciliationNextCheckAt" = CASE
          WHEN "createdAt" + INTERVAL '6 hours' > ${now}
            THEN "createdAt" + INTERVAL '6 hours'
          WHEN "createdAt" + INTERVAL '24 hours' > ${now}
            THEN "createdAt" + INTERVAL '24 hours'
          ELSE NULL
        END,
        "automaticReconciliationComplete" =
          "automaticReconciliationAttemptCount" + 1 >= 3
          OR "createdAt" + INTERVAL '24 hours' <= ${now}
      WHERE "id" = ${orderId}
        AND "createdAt" >= ${cutoff}
        AND "automaticReconciliationNextCheckAt" <= ${now}
        AND "automaticReconciliationAttemptCount" < 3
        AND "automaticReconciliationComplete" = false
        AND "status" = 'PENDING'::"OrderStatus"
        AND "paymentStatus" = 'PENDING'::"PaymentStatus"
        AND "paymentMethod" = 'RAZORPAY'::"SalePaymentMethod"
      RETURNING *
    `);

    return claimed[0] ?? null;
  }
}

export class PaymentReconciliationScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  public constructor(private readonly service = paymentReconciliationService) {}

  public start(): void {
    if (!this.service.isAutomaticEnabled()) {
      logger.info(
        "[PaymentReconciliation] Disabled by default; set PAYMENT_RECONCILIATION_ENABLED=true to enable",
      );
      return;
    }
    if (!this.service.automaticStartAt()) {
      logger.warn(
        "[PaymentReconciliation] Scheduler not started because PAYMENT_RECONCILIATION_START_AT is missing or invalid",
      );
      return;
    }
    if (this.timer) return;

    this.timer = setInterval(() => void this.run(), this.service.intervalMs());
    this.timer.unref?.();
    logger.info(
      { intervalMs: this.service.intervalMs() },
      "[PaymentReconciliation] Scheduler started",
    );
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async run(): Promise<{
    checked: number;
    synced: number;
    mismatched: number;
  } | null> {
    if (!this.service.isAutomaticEnabled() || this.running) return null;
    this.running = true;
    try {
      return await this.service.reconcileDueOrders();
    } catch (error) {
      logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        "[PaymentReconciliation] Scheduled reconciliation failed safely",
      );
      return null;
    } finally {
      this.running = false;
    }
  }
}

export const paymentReconciliationService = new PaymentReconciliationService();
export const paymentReconciliationScheduler =
  new PaymentReconciliationScheduler();
