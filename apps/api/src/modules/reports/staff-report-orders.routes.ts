/**
 * Admin "Order report for customer": staff place a report order for a customer and choose how it
 * is paid (see staff-report-orders.service.ts). Every route checks a permission on the server and
 * every state-changing action is written to the audit log.
 */
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod/v3';
import { adminService } from '../admin/admin.service';
import { checkPermission } from '../admin/rbac/check-permission';
import {
  createStaffReportOrderSchema,
  markStaffReportOrderPaidSchema,
  resendStaffReportLinkSchema,
  staffReportOrderListQuerySchema,
  staffReportOrdersService,
} from './staff-report-orders.service';

const idParamSchema = z.object({ id: z.string().uuid() });

function send(reply: FastifyReply, data: unknown, message: string, statusCode: number = 200) {
  return reply.status(statusCode).send({ statusCode, success: true, message, data });
}

/** Audit entry. `details` never carries a customer's contact data. */
async function audit(request: FastifyRequest, action: string, resource: string, details?: string) {
  await adminService.logAction({
    adminId: request.user.id,
    adminEmail: (request.user as { email?: string }).email || request.user.id,
    action,
    resource,
    details,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
}

export async function staffReportOrdersRoutes(fastify: FastifyInstance) {
  await fastify.register(async (admin) => {
    admin.addHook('onRequest', fastify.authenticate);
    admin.addHook('onRequest', fastify.authorize(['SUPER_ADMIN', 'ADMIN', 'SUPPORT']));

    admin.get('/admin/report-orders', {
      preHandler: [checkPermission('reports:read')],
      schema: { tags: ['Admin Reports'], summary: 'Report orders staff placed for customers' },
      handler: async (request, reply) => {
        const query = staffReportOrderListQuerySchema.parse(request.query);
        return send(reply, await staffReportOrdersService.list(query), 'Report orders fetched');
      },
    });

    admin.get('/admin/report-orders/:id', {
      preHandler: [checkPermission('reports:read')],
      schema: { tags: ['Admin Reports'], summary: 'One report order placed by staff' },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        return send(reply, await staffReportOrdersService.get(id), 'Report order fetched');
      },
    });

    admin.post('/admin/report-orders', {
      preHandler: [checkPermission('reports:create')],
      schema: { tags: ['Admin Reports'], summary: 'Order a report for an existing or a new customer' },
      handler: async (request, reply) => {
        const body = createStaffReportOrderSchema.parse(request.body);
        const { order, createdUser } = await staffReportOrdersService.create(body, { id: request.user.id });
        await audit(
          request,
          'REPORT_ORDER_FOR_CUSTOMER',
          `Order:${order.id}`,
          `${order.report?.title ?? 'Report'} (${order.report?.language ?? 'en'}); payment ${body.payment.option}; amount ${order.amountPaise} paise; discount ${order.discountPaise} paise`
        );
        if (createdUser) {
          await audit(request, 'CUSTOMER_CREATE_FOR_REPORT_ORDER', `User:${order.customer.id}`, 'Customer account created without a password (OTP login)');
        }
        return send(reply, order, 'Report order created', 201);
      },
    });

    admin.post('/admin/report-orders/:id/mark-paid', {
      preHandler: [checkPermission('reports:create')],
      schema: { tags: ['Admin Reports'], summary: 'Record the payment the customer made to staff' },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const body = markStaffReportOrderPaidSchema.parse(request.body);
        const order = await staffReportOrdersService.markPaid(id, body, { id: request.user.id });
        await audit(request, 'REPORT_ORDER_MARK_PAID', `Order:${id}`, `Paid by ${body.received.method}; amount ${order.amountPaise} paise`);
        return send(reply, order, 'Order marked paid');
      },
    });

    admin.post('/admin/report-orders/:id/cancel', {
      preHandler: [checkPermission('reports:create')],
      schema: { tags: ['Admin Reports'], summary: 'Cancel an unpaid report order and its payment link' },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const order = await staffReportOrdersService.cancel(id);
        await audit(request, 'REPORT_ORDER_CANCEL', `Order:${id}`);
        return send(reply, order, 'Order cancelled');
      },
    });

    admin.post('/admin/report-orders/:id/resend-link', {
      preHandler: [checkPermission('reports:create')],
      schema: { tags: ['Admin Reports'], summary: 'Ask Razorpay to send the payment link again' },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const { medium } = resendStaffReportLinkSchema.parse(request.body);
        const order = await staffReportOrdersService.resendLink(id, medium);
        await audit(request, 'REPORT_ORDER_RESEND_LINK', `Order:${id}`, `By ${medium}`);
        return send(reply, order, 'Payment link sent again');
      },
    });
  });
}
