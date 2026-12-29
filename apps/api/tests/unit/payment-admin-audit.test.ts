import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { prisma } from '../../src/services/prisma.service';
import { paymentReconciliationService } from '../../src/modules/payments/payment-reconciliation.service';
import { verifyAndSyncPayment } from '../../src/modules/payments/payments.admin.routes';

function staffRequest() {
  return {
    user: { id: 'admin-1', role: 'ADMIN', email: 'admin@example.test' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'payment-audit-test' },
    log: { error: vi.fn() },
  } as unknown as FastifyRequest;
}

describe('Admin payment verification audit durability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('persists an audit intent before reconciliation and records its result', async () => {
    const sequence: string[] = [];
    const createAudit = vi.spyOn(prisma.auditLog, 'create').mockImplementation(async ({ data }) => {
      sequence.push('audit-create');
      expect(data.action).toBe('PAYMENT_VERIFY_SYNC_PENDING');
      expect(data.resource).toBe('Order:order-1');
      return { id: 'audit-1' } as never;
    });
    const updateAudit = vi.spyOn(prisma.auditLog, 'update').mockImplementation(async ({ data }) => {
      sequence.push('audit-update');
      expect(data.action).toBe('PAYMENT_VERIFY_SYNC');
      return { id: 'audit-1' } as never;
    });
    vi.spyOn(paymentReconciliationService, 'syncOrder').mockImplementation(async () => {
      sequence.push('sync');
      return { status: 'SYNCED', paymentId: 'pay-1' } as never;
    });

    const result = await verifyAndSyncPayment(staffRequest(), 'order-1');

    expect(result.status).toBe('SYNCED');
    expect(sequence).toEqual(['audit-create', 'sync', 'audit-update']);
    expect(createAudit).toHaveBeenCalledTimes(1);
    expect(updateAudit).toHaveBeenCalledTimes(1);
  });

  it('does not reconcile when the durable audit intent cannot be created', async () => {
    vi.spyOn(prisma.auditLog, 'create').mockRejectedValue(new Error('audit database unavailable'));
    const syncOrder = vi.spyOn(paymentReconciliationService, 'syncOrder');

    await expect(verifyAndSyncPayment(staffRequest(), 'order-1')).rejects.toThrow('audit database unavailable');

    expect(syncOrder).not.toHaveBeenCalled();
  });

  it('leaves a durable pending audit entry and reports a failed result update', async () => {
    const request = staffRequest();
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({ id: 'audit-1' } as never);
    vi.spyOn(prisma.auditLog, 'update').mockRejectedValue(new Error('audit update unavailable'));
    vi.spyOn(paymentReconciliationService, 'syncOrder').mockResolvedValue({ status: 'SYNCED' } as never);

    await expect(verifyAndSyncPayment(request, 'order-1')).rejects.toThrow(
      'Payment verification completed, but its durable audit result could not be recorded.'
    );
    expect(request.log.error).toHaveBeenCalledWith(
      expect.objectContaining({ auditId: 'audit-1' }),
      'Payment verification completed with a durable pending audit record'
    );
  });
});
