import Fastify, { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { prisma } from '../../services/prisma.service';
import { logger } from '../../utils/logger';
import { webhooksRoutes, INTERNAL_PAYMENT_WEBHOOK_REPLAY_TOKEN } from './webhooks.routes';

interface ClaimedWebhookEvent {
  id: string;
  eventId: string;
  payload: Prisma.JsonValue;
  attemptCount: number;
}

const DEFAULT_POLL_INTERVAL_MS = 1000;
const WEBHOOK_LEASE_MS = 120_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 12;

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function retryDelayMs(attemptCount: number): number {
  const exponentialDelay = 1000 * 2 ** Math.max(0, attemptCount - 1);
  return Math.min(exponentialDelay, MAX_RETRY_DELAY_MS);
}

export class PaymentWebhookWorker {
  private app: FastifyInstance | null = null;
  private loop: Promise<void> | null = null;
  private stopping = false;
  private readonly pollIntervalMs = positiveInteger(process.env.PAYMENT_WEBHOOK_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS);
  private readonly maxAttempts = positiveInteger(process.env.PAYMENT_WEBHOOK_MAX_ATTEMPTS, DEFAULT_MAX_ATTEMPTS);

  public isEnabled(): boolean {
    return process.env.PAYMENT_WEBHOOK_WORKER_ENABLED?.trim().toLowerCase() !== 'false';
  }

  public start(): void {
    if (!this.isEnabled()) {
      logger.info('[PaymentWebhookWorker] Disabled by PAYMENT_WEBHOOK_WORKER_ENABLED=false');
      return;
    }
    if (this.loop) return;

    this.stopping = false;
    this.loop = this.runLoop();
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    await this.loop;
    this.loop = null;
    if (this.app) {
      await this.app.close();
      this.app = null;
    }
  }

  public async processNext(eventId?: string): Promise<boolean> {
    const claimed = await this.claimNext(eventId);
    if (!claimed) return false;

    try {
      const response = await (await this.getInternalApp()).inject({
        method: 'POST',
        url: '/razorpay',
        headers: {
          'content-type': 'application/json',
          'x-payment-webhook-replay': INTERNAL_PAYMENT_WEBHOOK_REPLAY_TOKEN,
          'x-razorpay-signature': 'trusted-durable-inbox-replay',
        },
        payload: JSON.stringify(claimed.payload),
      });

      if (response.statusCode < 500) {
        const current = await prisma.webhookEvent.findUnique({ where: { eventId: claimed.eventId }, select: { status: true } });
        if (current?.status === 'PROCESSED' || current?.status === 'REJECTED') return true;
      }

      await this.scheduleRetry(claimed, `Webhook replay returned HTTP ${response.statusCode}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown webhook worker error';
      await this.scheduleRetry(claimed, message);
      logger.error({ eventId: claimed.eventId, attemptCount: claimed.attemptCount, error: message }, '[PaymentWebhookWorker] Webhook replay failed');
    }

    return true;
  }

  public async enqueueCapturedPayment(payment: Record<string, unknown>, allowManualReplay = false): Promise<{ status: string; eventId: string }> {
    const paymentId = typeof payment.id === 'string' ? payment.id : '';
    if (!paymentId) throw new Error('Captured payment is missing a gateway payment ID');

    const eventId = `payment-reconciliation:${paymentId}`;
    const payload = {
      event: 'payment.captured',
      event_id: eventId,
      payload: { payment: { entity: payment } },
    };
    const existing = await prisma.webhookEvent.findUnique({ where: { eventId } });
    if (existing?.status === 'PROCESSED' || existing?.status === 'REJECTED') {
      return { status: existing.status, eventId };
    }

    if (existing) {
      await prisma.webhookEvent.update({
        where: { eventId },
        data: {
          status: allowManualReplay ? 'RECEIVED' : existing.status,
          attemptCount: allowManualReplay ? 0 : existing.attemptCount,
          payload: payload as Prisma.InputJsonValue,
          nextAttemptAt: allowManualReplay ? new Date() : existing.nextAttemptAt,
          leaseExpiresAt: null,
          lastError: allowManualReplay ? null : existing.lastError,
          processedAt: null,
        },
      });
    } else {
      try {
        await prisma.webhookEvent.create({
          data: {
            eventId,
            eventType: 'payment.captured',
            payload: payload as Prisma.InputJsonValue,
            status: 'RECEIVED',
            attemptCount: 0,
            nextAttemptAt: new Date(),
            processedAt: null,
          },
        });
      } catch (error) {
        if ((error as { code?: string })?.code !== 'P2002') throw error;
      }
    }

    await this.processNext(eventId);
    const updated = await prisma.webhookEvent.findUnique({ where: { eventId }, select: { status: true } });
    return { status: updated?.status ?? 'RECEIVED', eventId };
  }

  private async runLoop(): Promise<void> {
    while (!this.stopping) {
      try {
        const processed = await this.processNext();
        if (!processed) await this.pause(this.pollIntervalMs);
      } catch (error) {
        logger.error({ error: error instanceof Error ? error.message : String(error) }, '[PaymentWebhookWorker] Poll failed');
        await this.pause(Math.max(this.pollIntervalMs, 5000));
      }
    }
  }

  private async claimNext(eventId?: string): Promise<ClaimedWebhookEvent | null> {
    const rows = await prisma.$queryRaw<ClaimedWebhookEvent[]>`
      UPDATE "webhook_events"
      SET
        "status" = 'PROCESSING',
        "attemptCount" = "attemptCount" + 1,
        "leaseExpiresAt" = clock_timestamp() + (${WEBHOOK_LEASE_MS} * INTERVAL '1 millisecond'),
        "lastError" = NULL
      WHERE id = (
        SELECT id
        FROM "webhook_events"
        WHERE (
          ("status" IN ('RECEIVED', 'FAILED') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= clock_timestamp()))
          OR ("status" = 'PROCESSING' AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= clock_timestamp()))
        )
        AND (${eventId ?? null}::text IS NULL OR "eventId" = ${eventId ?? null}::text)
        ORDER BY "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING id, "eventId", payload, "attemptCount";
    `;

    return rows[0] ?? null;
  }

  private async scheduleRetry(event: ClaimedWebhookEvent, errorMessage: string): Promise<void> {
    const exhausted = event.attemptCount >= this.maxAttempts;
    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: {
        status: exhausted ? 'DEAD' : 'FAILED',
        nextAttemptAt: exhausted ? null : new Date(Date.now() + retryDelayMs(event.attemptCount)),
        leaseExpiresAt: null,
        lastError: errorMessage.slice(0, 1000),
        processedAt: null,
      },
    });
  }

  private async getInternalApp(): Promise<FastifyInstance> {
    if (this.app) return this.app;

    const app = Fastify({ logger: false });
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
      try {
        const rawBody = body.toString('utf8');
        (request as typeof request & { rawBody: string }).rawBody = rawBody;
        done(null, rawBody.trim() ? JSON.parse(rawBody) : {});
      } catch (error) {
        done(error as Error, undefined);
      }
    });
    await app.register(webhooksRoutes);
    await app.ready();
    this.app = app;
    return app;
  }

  private async pause(durationMs: number): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, durationMs));
  }
}

export const paymentWebhookWorker = new PaymentWebhookWorker();
