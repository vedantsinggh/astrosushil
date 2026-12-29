import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
}));

vi.mock('../../src/services/prisma.service', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    webhookEvent: {
      findUnique: mocks.findUnique,
      update: mocks.update,
    },
  },
}));

vi.mock('../../src/modules/webhooks/webhooks.routes', () => ({
  INTERNAL_PAYMENT_WEBHOOK_REPLAY_TOKEN: 'unit-test-token',
  webhooksRoutes: async (fastify: import('fastify').FastifyInstance) => {
    fastify.post('/razorpay', async (_request, reply) => reply.status(503).send({ status: 'unavailable' }));
  },
}));

import { paymentWebhookWorker } from '../../src/modules/webhooks/payment-webhook-worker';

function claim(attemptCount: number) {
  mocks.queryRaw.mockResolvedValueOnce([
    {
      id: 'webhook-row',
      eventId: 'event-retry',
      payload: { event: 'payment.failed', event_id: 'event-retry', payload: {} },
      attemptCount,
    },
  ]);
  mocks.findUnique.mockResolvedValue({ status: 'PROCESSING' });
}

describe('payment webhook retry policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await paymentWebhookWorker.stop();
  });

  it('schedules exponential retry after a temporary worker delivery failure', async () => {
    claim(1);
    const startedAt = Date.now();

    await expect(paymentWebhookWorker.processNext('event-retry')).resolves.toBe(true);

    const retry = mocks.update.mock.calls[0][0].data;
    expect(retry.status).toBe('FAILED');
    expect(retry.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(startedAt + 900);
    expect(retry.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + 1200);
    expect(retry.leaseExpiresAt).toBeNull();
  });

  it('moves an exhausted event to dead letter instead of retrying forever', async () => {
    claim(12);

    await expect(paymentWebhookWorker.processNext('event-retry')).resolves.toBe(true);

    expect(mocks.update.mock.calls[0][0].data).toEqual(expect.objectContaining({
      status: 'DEAD',
      nextAttemptAt: null,
      leaseExpiresAt: null,
    }));
  });

  it('resets the exhausted retry budget only for explicit manual replay', async () => {
    mocks.findUnique
      .mockResolvedValueOnce({ status: 'DEAD', attemptCount: 12, nextAttemptAt: null, lastError: 'provider unavailable' })
      .mockResolvedValueOnce({ status: 'RECEIVED' });
    const processNext = vi.spyOn(paymentWebhookWorker, 'processNext').mockResolvedValue(false);

    await paymentWebhookWorker.enqueueCapturedPayment({ id: 'pay_manual_retry', status: 'captured', captured: true }, true);

    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'RECEIVED', attemptCount: 0, lastError: null }),
    }));
    processNext.mockRestore();
  });
});
