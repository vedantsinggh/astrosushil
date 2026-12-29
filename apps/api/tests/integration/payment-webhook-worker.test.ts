import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/services/prisma.service';
import { paymentWebhookWorker } from '../../src/modules/webhooks/payment-webhook-worker';

const eventIds: string[] = [];

function eventId(label: string): string {
  const id = `phase1-payment-worker-${label}-${crypto.randomUUID()}`;
  eventIds.push(id);
  return id;
}

async function createEvent(id: string, status: string, leaseExpiresAt: Date | null = null) {
  await prisma.webhookEvent.create({
    data: {
      eventId: id,
      eventType: 'payment.failed',
      payload: { event: 'payment.failed', event_id: id, payload: {} },
      status,
      attemptCount: 0,
      leaseExpiresAt,
      nextAttemptAt: null,
      processedAt: null,
    },
  });
}

afterAll(async () => {
  if (eventIds.length > 0) {
    await prisma.webhookEvent.deleteMany({ where: { eventId: { in: eventIds } } });
  }
});

describe('durable payment webhook worker', () => {
  it('processes a durable inbox event exactly once under concurrent worker claims', async () => {
    const id = eventId('concurrent');
    await createEvent(id, 'RECEIVED');

    const results = await Promise.all([
      paymentWebhookWorker.processNext(id),
      paymentWebhookWorker.processNext(id),
    ]);

    const stored = await prisma.webhookEvent.findUniqueOrThrow({ where: { eventId: id } });
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(stored.status).toBe('PROCESSED');
    expect(stored.attemptCount).toBe(1);
  });

  it('recovers a processing lease left behind by a stopped worker', async () => {
    const id = eventId('stale-lease');
    await createEvent(id, 'PROCESSING', new Date(Date.now() - 1000));

    expect(await paymentWebhookWorker.processNext(id)).toBe(true);

    const stored = await prisma.webhookEvent.findUniqueOrThrow({ where: { eventId: id } });
    expect(stored.status).toBe('PROCESSED');
    expect(stored.attemptCount).toBe(1);
    expect(stored.leaseExpiresAt).toBeNull();
  });

  it('recovers legacy processing rows that predate lease tracking', async () => {
    const id = eventId('legacy-processing');
    await createEvent(id, 'PROCESSING');

    expect(await paymentWebhookWorker.processNext(id)).toBe(true);

    const stored = await prisma.webhookEvent.findUniqueOrThrow({ where: { eventId: id } });
    expect(stored.status).toBe('PROCESSED');
    expect(stored.attemptCount).toBe(1);
  });
});
