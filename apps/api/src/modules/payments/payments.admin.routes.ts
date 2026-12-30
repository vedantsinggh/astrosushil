/**
 * Staff refund (owner decision 2026-11-24, open-questions M4: refunds are staff-only).
 *
 * Registered without a prefix under /api/v1:
 *   POST /admin/payments/orders/:id/refund   permission payments:refund   audit ORDER_REFUND_ISSUED
 *
 * The refund itself is `commerceService.requestRefund` (balance check, idempotency key, gateway
 * call, order and fulfilment state). This route adds the permission check and the audit entry.
 */
import { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod/v3';
import { prisma } from '../../services/prisma.service';
import { adminService } from '../admin/admin.service';
import { checkPermission } from '../admin/rbac/check-permission';
import { paymentsService } from './payments.service';
import { paymentReconciliationService } from './payment-reconciliation.service';
import { paymentHealthService } from './payment-health.service';
import {
  paymentAdminSearchService,
  PAYMENT_SEARCH_STATUSES,
} from './payment-admin-search.service';

const paymentSearchDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Invalid calendar date');

export const adminPaymentSearchQuerySchema = z
  .object({
    query: z.string().trim().max(100).optional().default(''),
    status: z.enum(PAYMENT_SEARCH_STATUSES).optional().default('ALL'),
    from: paymentSearchDateSchema.optional(),
    to: paymentSearchDateSchema.optional(),
    page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  })
  .superRefine((query, context) => {
    if (query.from && query.to && query.from > query.to) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'From date must not be after To date',
      });
    }
  });

export const adminRefundParamsSchema = z.object({ id: z.string().uuid('Invalid order id') });

export const adminRefundBodySchema = z.object({
  /** INR paise; omitted = everything still refundable on the order. */
  amountPaise: z.number().int().positive().optional(),
  /** Why the refund is made. Required for staff: it is the only explanation the audit trail carries. */
  reason: z.string().trim().min(3, 'A reason is required').max(500),
  /** Repeating a request with the same key returns the first refund instead of issuing another. */
  idempotencyKey: z.string().min(4).max(128).optional(),
});

export type AdminRefundBody = z.infer<typeof adminRefundBodySchema>;

export function staffActor(request: FastifyRequest): { id: string; role: string; email: string | null } {
  return {
    id: request.user.id,
    role: request.user.role,
    email: (request.user as { email?: string }).email ?? null,
  };
}

/**
 * Writes a durable audit intent before payment reconciliation can settle an order.
 * The intent is updated with the result; if the result update fails, the durable
 * pending record remains available for investigation.
 */
export async function verifyAndSyncPayment(request: FastifyRequest, orderId: string) {
  const actor = staffActor(request);
  const audit = await prisma.auditLog.create({
    data: {
      adminId: actor.id,
      adminEmail: actor.email || actor.id,
      action: 'PAYMENT_VERIFY_SYNC_PENDING',
      resource: `Order:${orderId}`,
      details: 'Admin verification requested; outcome pending.',
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    },
  });

  let result: Awaited<ReturnType<typeof paymentReconciliationService.syncOrder>>;
  try {
    result = await paymentReconciliationService.syncOrder(orderId, 'admin');
  } catch (error) {
    try {
      await prisma.auditLog.update({
        where: { id: audit.id },
        data: {
          action: 'PAYMENT_VERIFY_SYNC_FAILED',
          details: `Payment verification failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        },
      });
    } catch (auditError) {
      request.log.error({ auditId: audit.id, auditError }, 'Failed to update durable payment verification audit record');
    }
    throw error;
  }

  try {
    await prisma.auditLog.update({
      where: { id: audit.id },
      data: {
        action: 'PAYMENT_VERIFY_SYNC',
        details: `Admin verification result: ${result.status}${result.paymentId ? `. Captured payment ${result.paymentId}` : ''}`,
      },
    });
  } catch (auditError) {
    request.log.error({ auditId: audit.id, auditError }, 'Payment verification completed with a durable pending audit record');
    throw new Error('Payment verification completed, but its durable audit result could not be recorded.');
  }

  return result;
}

/** Records a durable audit entry around a read-only gateway status lookup. */
export async function checkPaymentStatus(request: FastifyRequest, orderId: string) {
  const actor = staffActor(request);
  const audit = await prisma.auditLog.create({
    data: {
      adminId: actor.id,
      adminEmail: actor.email || actor.id,
      action: 'PAYMENT_STATUS_CHECK_PENDING',
      resource: `Order:${orderId}`,
      details: 'Read-only Razorpay status check requested; outcome pending.',
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    },
  });

  let result: Awaited<ReturnType<typeof paymentReconciliationService.checkOrderStatus>>;
  try {
    result = await paymentReconciliationService.checkOrderStatus(orderId);
  } catch (error) {
    try {
      await prisma.auditLog.update({
        where: { id: audit.id },
        data: {
          action: 'PAYMENT_STATUS_CHECK_FAILED',
          details: `Read-only payment status check failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        },
      });
    } catch (auditError) {
      request.log.error({ auditId: audit.id, auditError }, 'Failed to update durable payment status audit record');
    }
    throw error;
  }

  try {
    await prisma.auditLog.update({
      where: { id: audit.id },
      data: {
        action: result.status === 'VERIFICATION_FAILED' ? 'PAYMENT_STATUS_CHECK_FAILED' : 'PAYMENT_STATUS_CHECK',
        details: `Read-only Razorpay status result: ${result.status}${result.paymentId ? `. Captured payment ${result.paymentId}` : ''}`,
      },
    });
  } catch (auditError) {
    request.log.error({ auditId: audit.id, auditError }, 'Read-only payment status completed with a durable pending audit record');
    throw new Error('Payment status was checked, but its durable audit result could not be recorded.');
  }

  return result;
}

/**
 * Issues the refund and writes the audit entry. Shared with the booking payment-conflict action so
 * both staff refund paths behave the same.
 */
export async function issueStaffRefund(
  request: FastifyRequest,
  orderId: string,
  body: AdminRefundBody,
  context?: string
) {
  const actor = staffActor(request);
  try {
    const result = await paymentsService.refundAsStaff({ ...body, orderId }, actor);
    await adminService.logAction({
      adminId: actor.id,
      adminEmail: actor.email || actor.id,
      action: 'ORDER_REFUND_ISSUED',
      resource: `Order:${orderId}`,
      details: `Refund ${result.refund.id} of ${result.refund.amount} paise, status ${result.refund.status}. Order is now ${result.order.status}. Reason: ${body.reason}${context ? `. ${context}` : ''}`,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return result;
  } catch (err) {
    await adminService.logAction({
      adminId: actor.id,
      adminEmail: actor.email || actor.id,
      action: 'ORDER_REFUND_REFUSED',
      resource: `Order:${orderId}`,
      details: `Refund of ${body.amountPaise ?? 'the refundable balance'} paise was not issued: ${err instanceof Error ? err.message : 'unknown error'}${context ? `. ${context}` : ''}`,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    throw err;
  }
}

export async function paymentsAdminRoutes(fastify: FastifyInstance) {
  await fastify.register(async (admin) => {
    admin.addHook('onRequest', fastify.authenticate);
    admin.addHook('onRequest', fastify.authorize(['SUPER_ADMIN', 'ADMIN', 'SUPPORT']));

    admin.post('/admin/payments/orders/:id/refund', {
      schema: {
        tags: ['Admin Payments'],
        summary: 'Refund a paid order, in full or in part (staff only)',
        security: [{ bearerAuth: [] }],
      },
      preHandler: [checkPermission('payments:refund')],
      handler: async (request, reply) => {
        const { id } = adminRefundParamsSchema.parse(request.params);
        const body = adminRefundBodySchema.parse(request.body ?? {});
        const result = await issueStaffRefund(request, id, body);
        return reply.status(200).send(result);
      },
    });

    admin.get('/admin/payments/health', {
      schema: {
        tags: ['Admin Payments'],
        summary: 'Payment inbox, worker heartbeat, and reconciliation health',
        security: [{ bearerAuth: [] }],
      },
      preHandler: [checkPermission('payments:read')],
      handler: async (_request, reply) => reply.status(200).send(await paymentHealthService.getHealth()),
    });

    admin.get('/admin/payments/search', {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Admin Payments'],
        summary: 'Search and filter payment orders for staff review',
        security: [{ bearerAuth: [] }],
      },
      preHandler: [checkPermission('payments:read')],
      handler: async (request, reply) => {
        const query = adminPaymentSearchQuerySchema.parse(request.query);
        return reply.status(200).send(await paymentAdminSearchService.search(query));
      },
    });

    admin.get('/admin/payments/orders/:id/check-status', {
      config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
      schema: {
        tags: ['Admin Payments'],
        summary: 'Read Razorpay payment status without synchronizing an order',
        security: [{ bearerAuth: [] }],
      },
      preHandler: [checkPermission('payments:read')],
      handler: async (request, reply) => {
        const { id } = adminRefundParamsSchema.parse(request.params);
        return reply.status(200).send(await checkPaymentStatus(request, id));
      },
    });

    admin.post('/admin/payments/orders/:id/verify-sync', {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['Admin Payments'],
        summary: 'Read Razorpay state and sync an already captured payment',
        security: [{ bearerAuth: [] }],
      },
      preHandler: [checkPermission('payments:verify_sync')],
      handler: async (request, reply) => {
        const { id } = adminRefundParamsSchema.parse(request.params);
        const result = await verifyAndSyncPayment(request, id);
        return reply.status(200).send(result);
      },
    });
  });
}
