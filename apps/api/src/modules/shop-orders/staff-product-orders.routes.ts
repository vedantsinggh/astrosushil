/**
 * Admin "Order product for customer": staff place a shop order for a customer and choose how it
 * is paid (see staff-product-orders.service.ts). Every route checks a permission on the server and
 * every state-changing action is written to the audit log.
 */
import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod/v3";
import { adminService } from "../admin/admin.service";
import { checkPermission } from "../admin/rbac/check-permission";
import {
  createStaffProductOrderSchema,
  markStaffProductOrderPaidSchema,
  resendStaffProductLinkSchema,
  staffProductOrderListQuerySchema,
  staffProductOrdersService,
  staffProductQuoteSchema,
} from "./staff-product-orders.service";

const idParamSchema = z.object({ id: z.string().uuid() });

function send(
  reply: FastifyReply,
  data: unknown,
  message: string,
  statusCode: number = 200,
) {
  return reply
    .status(statusCode)
    .send({ statusCode, success: true, message, data });
}

/** Audit entry. `details` never carries a customer's contact data. */
async function audit(
  request: FastifyRequest,
  action: string,
  resource: string,
  details?: string,
) {
  await adminService.logAction({
    adminId: request.user.id,
    adminEmail: (request.user as { email?: string }).email || request.user.id,
    action,
    resource,
    details,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
}

export async function staffProductOrdersRoutes(fastify: FastifyInstance) {
  await fastify.register(async (admin) => {
    admin.addHook("onRequest", fastify.authenticate);
    admin.addHook(
      "onRequest",
      fastify.authorize(["SUPER_ADMIN", "ADMIN", "SUPPORT"]),
    );

    admin.get("/admin/product-orders", {
      preHandler: [checkPermission("orders:read")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Product orders staff placed for customers",
      },
      handler: async (request, reply) => {
        const query = staffProductOrderListQuerySchema.parse(request.query);
        return send(
          reply,
          await staffProductOrdersService.list(query),
          "Product orders fetched",
        );
      },
    });

    admin.get("/admin/product-orders/customers/:id/addresses", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "A customer's saved delivery addresses",
      },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        return send(
          reply,
          await staffProductOrdersService.addresses(id),
          "Addresses fetched",
        );
      },
    });

    admin.get("/admin/product-orders/:id", {
      preHandler: [checkPermission("orders:read")],
      schema: {
        tags: ["Admin Shop"],
        summary: "One product order placed by staff",
      },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        return send(
          reply,
          await staffProductOrdersService.get(id),
          "Product order fetched",
        );
      },
    });

    admin.post("/admin/product-orders/quote", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Price products for a customer without ordering",
      },
      handler: async (request, reply) => {
        const body = staffProductQuoteSchema.parse(request.body);
        return send(
          reply,
          await staffProductOrdersService.quote(body),
          "Price calculated",
        );
      },
    });

    admin.post("/admin/product-orders", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Order products for an existing or a new customer",
      },
      handler: async (request, reply) => {
        const body = createStaffProductOrderSchema.parse(request.body);
        const { order, createdUser } = await staffProductOrdersService.create(
          body,
          { id: request.user.id },
        );
        await audit(
          request,
          "PRODUCT_ORDER_FOR_CUSTOMER",
          `Order:${order.id}`,
          `${order.items.length} item(s); payment ${body.payment.option}; ${order.handedOver ? "handed over in person; " : ""}amount ${order.amountPaise} paise${body.shippingOverridePaise === undefined ? "" : `; shipping default ${order.defaultShippingPaise ?? 0} paise, overridden to ${order.shippingPaise} paise by staff ${request.user.id}`}`,
        );
        if (createdUser) {
          await audit(
            request,
            "CUSTOMER_CREATE_FOR_PRODUCT_ORDER",
            `User:${order.customer.id}`,
            "Customer account created without a password (OTP login)",
          );
        }
        return send(reply, order, "Product order created", 201);
      },
    });

    admin.post("/admin/product-orders/:id/mark-paid", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Record the payment the customer made to staff",
      },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const body = markStaffProductOrderPaidSchema.parse(request.body);
        const order = await staffProductOrdersService.markPaid(id, body, {
          id: request.user.id,
        });
        await audit(
          request,
          "PRODUCT_ORDER_MARK_PAID",
          `Order:${id}`,
          `Paid by ${body.received.method}; amount ${order.amountPaise} paise`,
        );
        return send(reply, order, "Order marked paid");
      },
    });

    admin.post("/admin/product-orders/:id/cancel", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Cancel an unpaid product order and its payment link",
      },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const order = await staffProductOrdersService.cancel(id, {
          id: request.user.id,
        });
        await audit(request, "PRODUCT_ORDER_CANCEL", `Order:${id}`);
        return send(reply, order, "Order cancelled");
      },
    });

    admin.post("/admin/product-orders/:id/resend-link", {
      preHandler: [checkPermission("orders:create")],
      schema: {
        tags: ["Admin Shop"],
        summary: "Ask Razorpay to send the payment link again",
      },
      handler: async (request, reply) => {
        const { id } = idParamSchema.parse(request.params);
        const { medium } = resendStaffProductLinkSchema.parse(request.body);
        const order = await staffProductOrdersService.resendLink(id, medium);
        await audit(
          request,
          "PRODUCT_ORDER_RESEND_LINK",
          `Order:${id}`,
          `By ${medium}`,
        );
        return send(reply, order, "Payment link sent again");
      },
    });
  });
}
