import { InvoiceAllocationStatus, LedgerTransactionType, OrderItemType, OrderStatus, PaymentStatus, Prisma, SalePaymentMethod } from '@prisma/client';
import { z } from 'zod/v3';
import { prisma } from '../../services/prisma.service';
import { paymentService } from '../../services/payment.service';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../errors/app-error';
import { logger } from '../../utils/logger';
import { normalizePhoneNumber } from '../../utils/phone';
import { commerceService } from '../commerce/commerce.service';
import { settleOrderPaid } from '../commerce/money/settlement';
import { fulfillmentService } from '../fulfillment/fulfillment.service';
import { transactionsService } from '../transactions/transactions.service';
import { webReportsService } from '../web-astrology/web-reports.service';
import { staffReportItemSchema } from '../web-astrology/web-reports.schemas';

/**
 * Staff order a report for a customer (admin "Order report for customer"). Owner decision
 * 2026-12-02: every way of being paid is offered, and the report follows the normal delayed
 * delivery (REPORT_SEND_DELAY_HOURS after completion), like any customer purchase.
 *
 *  - PAYMENT_LINK   a Razorpay Payment Link is created (Razorpay can SMS / e-mail it; staff can copy
 *                   it). The `payment_link.paid` webhook settles the order and starts the report.
 *  - MANUAL         staff already collected the money (cash, UPI, bank transfer, ...): the order is
 *                   paid at once, with a ledger row and an INV-AS invoice number.
 *  - PAY_LATER      the order waits unpaid; staff mark it paid when the customer pays them.
 *  - COMPLIMENTARY  free of charge: paid at ₹0, no invoice number is used.
 * A waiting order (PAYMENT_LINK / PAY_LATER) can later be marked paid or cancelled.
 *
 * The order line, price, GST, coupon and birth profiles go through the website purchase code
 * (WebReportsService.prepareStaffOrderItem + CommerceService.createOrder), so the paid order is
 * fulfilled exactly like a website purchase.
 */

export const MANUAL_PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'OTHER'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

const manualPaymentSchema = z
  .object({
    method: z.enum(MANUAL_PAYMENT_METHODS),
    /** UPI / bank reference, cheque number, ... */
    reference: z.string().trim().max(200).optional(),
  })
  .strict();

export const createStaffReportOrderSchema = z
  .object({
    userId: z.string().uuid().optional(),
    /** New customer (when no userId): OTP login, no password. */
    name: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().min(6).max(20).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    item: staffReportItemSchema,
    payment: z.discriminatedUnion('option', [
      z.object({
        option: z.literal('PAYMENT_LINK'),
        notifySms: z.boolean().default(true),
        notifyEmail: z.boolean().default(true),
        /** Days the link stays payable (1–30). */
        expiresInDays: z.number().int().min(1).max(30).default(7),
      }),
      z.object({ option: z.literal('MANUAL'), received: manualPaymentSchema }),
      z.object({ option: z.literal('PAY_LATER') }),
      z.object({ option: z.literal('COMPLIMENTARY') }),
    ]),
    couponCode: z.string().trim().min(3).max(20).optional(),
    /** Staff discount in INR paise, spread over the order before GST (as a coupon would be). */
    discountPaise: z.number().int().min(0).max(100_000_000).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.userId) || Boolean(d.name && d.phone), {
    message: 'Give an existing customer (userId) or a new customer (name and phone)',
    path: ['userId'],
  })
  .refine((d) => !(d.couponCode && d.discountPaise), {
    message: 'Coupons cannot be combined with a staff discount',
    path: ['couponCode'],
  })
  .refine((d) => d.payment.option !== 'COMPLIMENTARY' || (!d.couponCode && !d.discountPaise), {
    message: 'A complimentary report has no coupon or discount',
    path: ['payment'],
  });
export type CreateStaffReportOrderInput = z.infer<typeof createStaffReportOrderSchema>;

export const markStaffReportOrderPaidSchema = z
  .object({ received: manualPaymentSchema, note: z.string().trim().max(1000).optional() })
  .strict();
export type MarkStaffReportOrderPaidInput = z.infer<typeof markStaffReportOrderPaidSchema>;

export const resendStaffReportLinkSchema = z.object({ medium: z.enum(['sms', 'email']) }).strict();

export const staffReportOrderListQuerySchema = z.object({
  status: z.enum(['ALL', 'WAITING', 'PAID', 'CANCELLED']).default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

type PaymentOption = CreateStaffReportOrderInput['payment']['option'];

/** Stored on `orders.metadata.staffOrder`. */
export interface StaffOrderMeta {
  createdByAdminId: string;
  createdByName: string | null;
  paymentOption: PaymentOption;
  note: string | null;
  paymentLink?: { id: string; shortUrl: string; expiresAt: string; isTestMode: boolean };
  received?: { method: ManualPaymentMethod; reference: string | null; recordedByAdminId: string; recordedAt: string };
  cancelledAt?: string;
}

export interface StaffActor {
  id: string;
}

function staffMetaOf(metadata: Prisma.JsonValue | null): StaffOrderMeta | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const meta = (metadata as Record<string, unknown>).staffOrder;
  return meta && typeof meta === 'object' ? (meta as unknown as StaffOrderMeta) : null;
}

function withStaffMeta(metadata: Prisma.JsonValue | null, staff: StaffOrderMeta): Prisma.InputJsonValue {
  const base = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
  return { ...base, staffOrder: staff } as unknown as Prisma.InputJsonValue;
}

const ORDER_INCLUDE = {
  items: true,
  user: { select: { id: true, fullName: true, email: true, phoneNumber: true } },
  reports: { select: { id: true, status: true, completedAt: true, language: true } },
} satisfies Prisma.OrderInclude;

type StaffOrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

function view(order: StaffOrderRow, invoiceNumber: string | null = null) {
  const staff = staffMetaOf(order.metadata);
  const item = order.items.find((i) => i.itemType === OrderItemType.REPORT) ?? order.items[0];
  const meta = (item?.metadata ?? {}) as { language?: string };
  return {
    id: order.id,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    amountPaise: order.amount,
    discountPaise: order.discountAmount ?? 0,
    taxPaise: order.taxAmount ?? 0,
    customer: order.user,
    report: item ? { catalogId: item.catalogId, title: item.title, language: meta.language ?? 'en' } : null,
    reports: order.reports,
    invoiceNumber,
    paymentOption: staff?.paymentOption ?? null,
    paymentLink: staff?.paymentLink ?? null,
    received: staff?.received ?? null,
    note: staff?.note ?? null,
    createdByName: staff?.createdByName ?? null,
  };
}
export type StaffReportOrderView = ReturnType<typeof view>;

export class StaffReportOrdersService {
  private async staffName(adminId: string): Promise<string | null> {
    const admin = await prisma.user.findUnique({ where: { id: adminId }, select: { fullName: true, email: true } });
    return admin?.fullName?.trim() || admin?.email || null;
  }

  private async load(orderId: string): Promise<StaffOrderRow> {
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!order || !staffMetaOf(order.metadata)) throw new NotFoundError('Staff report order not found');
    return order;
  }

  private async views(orders: StaffOrderRow[]) {
    const invoices = await prisma.invoice.findMany({
      where: { orderId: { in: orders.map((o) => o.id) } },
      select: { orderId: true, number: true },
    });
    const numbers = new Map(invoices.map((i) => [i.orderId, i.number]));
    return orders.map((o) => view(o, numbers.get(o.id) ?? null));
  }

  private async viewOf(orderId: string) {
    return (await this.views([await this.load(orderId)]))[0];
  }

  private async resolveCustomer(input: CreateStaffReportOrderInput) {
    const select = { id: true, fullName: true, phoneNumber: true, email: true } as const;
    if (input.userId) {
      const found = await prisma.user.findUnique({ where: { id: input.userId }, select });
      if (!found) throw new NotFoundError('Customer not found');
      return { user: found, created: false };
    }
    const phoneNumber = normalizePhoneNumber(input.phone as string);
    const email = input.email || null;
    const clash = await prisma.user.findFirst({
      where: { OR: [{ phoneNumber }, ...(email ? [{ email }] : [])] },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictError('A customer with this phone number or e-mail already exists. Select the existing customer instead.');
    }
    // No passwordHash: the customer logs in with an OTP sent to this phone.
    const user = await prisma.user.create({
      data: { fullName: (input.name as string).trim(), phoneNumber, email, role: 'USER' },
      select,
    });
    return { user, created: true };
  }

  public async create(input: CreateStaffReportOrderInput, actor: StaffActor) {
    const option = input.payment.option;
    const { user, created } = await this.resolveCustomer(input);
    const line = await webReportsService.prepareStaffOrderItem(user, input.item);

    // Complimentary: the full price is taken off, so the order totals ₹0.
    const discountPaise = option === 'COMPLIMENTARY' ? line.pricePaise : input.discountPaise;

    const order = await commerceService.createOrder(
      {
        items: [{ catalogId: line.catalogId, quantity: 1, metadata: line.metadata }],
        gateway: 'none',
        ...(discountPaise ? { discountPaise } : {}),
        ...(input.couponCode ? { couponCode: input.couponCode } : {}),
        notes: `Report ordered by staff for the customer (${option.toLowerCase().replace('_', ' ')})`,
      },
      user
    );

    if (option !== 'COMPLIMENTARY' && order.amount <= 0) {
      throw new ValidationError('The order total is ₹0; choose Complimentary for a free report');
    }

    const staff: StaffOrderMeta = {
      createdByAdminId: actor.id,
      createdByName: await this.staffName(actor.id),
      paymentOption: option,
      note: input.note?.trim() || null,
    };

    if (input.payment.option === 'PAYMENT_LINK') {
      const payment = input.payment;
      const expiresAt = new Date(Date.now() + payment.expiresInDays * 24 * 3600 * 1000);
      try {
        const link = await paymentService.createPaymentLink({
          amountPaise: order.amount,
          referenceId: order.orderId,
          description: `${line.title} (${line.language === 'hi' ? 'Hindi' : 'English'})`,
          customer: { name: user.fullName, contact: user.phoneNumber, email: user.email },
          notify: { sms: payment.notifySms && Boolean(user.phoneNumber), email: payment.notifyEmail && Boolean(user.email) },
          expireBy: Math.floor(expiresAt.getTime() / 1000),
          notes: { orderId: order.orderId },
        });
        staff.paymentLink = { id: link.id, shortUrl: link.shortUrl, expiresAt: expiresAt.toISOString(), isTestMode: Boolean(link.isTestMode) };
      } catch (err) {
        // No link, no way to pay: the order is cancelled rather than left waiting for nothing.
        await this.cancelUnpaid(order.orderId);
        throw new AppError(err instanceof Error ? err.message : 'The payment link could not be created', 502, 'PAYMENT_LINK_FAILED');
      }
    }

    const current = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId }, select: { metadata: true } });
    await prisma.order.update({ where: { id: order.orderId }, data: { metadata: withStaffMeta(current.metadata, staff) } });

    if (input.payment.option === 'MANUAL') {
      await this.settle(order.orderId, { received: input.payment.received }, actor, user.fullName);
    } else if (option === 'COMPLIMENTARY') {
      await this.settle(order.orderId, null, actor, user.fullName);
    }

    logger.info({ orderId: order.orderId, option, adminId: actor.id }, '[staff-report-orders] Report order created for a customer');
    return { order: await this.viewOf(order.orderId), createdUser: created };
  }

  /** Staff record the customer's payment for a waiting order (customer paid them directly). */
  public async markPaid(orderId: string, input: MarkStaffReportOrderPaidInput, actor: StaffActor) {
    const order = await this.load(orderId);
    if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.FAILED) {
      throw new ConflictError(`This order is ${order.status.toLowerCase()}; only an unpaid order can be marked paid`);
    }
    const staff = staffMetaOf(order.metadata) as StaffOrderMeta;
    if (input.note?.trim()) {
      staff.note = [staff.note, input.note.trim()].filter(Boolean).join('\n');
      await prisma.order.update({ where: { id: orderId }, data: { metadata: withStaffMeta(order.metadata, staff) } });
    }
    await this.settle(orderId, { received: input.received }, actor, order.user.fullName);
    // The link must not take the money a second time (best effort; a late capture on a paid order
    // is recorded for staff by the webhook, never applied twice).
    if (staff.paymentLink) await paymentService.cancelPaymentLink(staff.paymentLink.id);
    return this.viewOf(orderId);
  }

  /**
   * Marks the order paid outside the gateway, in one transaction under the order row lock (the
   * settlement contract in commerce/money/settlement.ts), then starts the report. `received` null
   * is a complimentary order: no invoice number is used for a ₹0 sale.
   */
  private async settle(
    orderId: string,
    payment: { received: z.infer<typeof manualPaymentSchema> } | null,
    actor: StaffActor,
    customerName: string | null
  ) {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ status: OrderStatus }>>`
        SELECT status FROM "orders" WHERE id = ${orderId} FOR UPDATE;
      `;
      const status = locked[0]?.status;
      if (status !== OrderStatus.PENDING && status !== OrderStatus.FAILED) {
        throw new ConflictError('This order is no longer unpaid');
      }
      const current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { metadata: true } });
      const staff = staffMetaOf(current.metadata) as StaffOrderMeta;
      if (payment) {
        staff.received = {
          method: payment.received.method,
          reference: payment.received.reference?.trim() || null,
          recordedByAdminId: actor.id,
          recordedAt: new Date().toISOString(),
        };
      }
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.PAID,
          paymentStatus: PaymentStatus.CAPTURED,
          paymentMethod: SalePaymentMethod.MANUAL,
          paidAt: new Date(),
          version: { increment: 1 },
          metadata: withStaffMeta(current.metadata, staff),
        },
      });
      if (!payment) {
        // A ₹0 sale is not invoiced.
        await tx.invoice.upsert({
          where: { orderId },
          update: {},
          create: { orderId, saleType: LedgerTransactionType.REPORT, status: InvoiceAllocationStatus.NOT_REQUIRED },
        });
      }
      await fulfillmentService.createFulfillmentUnitsForOrder(orderId, tx);
      await fulfillmentService.reconcileOrderFulfillment(orderId, tx);
      await settleOrderPaid(tx, orderId, {}, { customerName });
    });
    await webReportsService.onReportOrderPaid(orderId);
  }

  private async cancelUnpaid(orderId: string): Promise<boolean> {
    const result = await prisma.order.updateMany({
      where: { id: orderId, status: { in: [OrderStatus.PENDING, OrderStatus.FAILED] } },
      data: { status: OrderStatus.CANCELLED },
    });
    if (result.count === 1) await transactionsService.markOrderFailed(orderId);
    return result.count === 1;
  }

  /** Cancels a waiting order and its payment link. */
  public async cancel(orderId: string) {
    const order = await this.load(orderId);
    const staff = staffMetaOf(order.metadata) as StaffOrderMeta;
    if (!(await this.cancelUnpaid(orderId))) {
      throw new ConflictError(`This order is ${order.status.toLowerCase()}; only an unpaid order can be cancelled`);
    }
    if (staff.paymentLink) await paymentService.cancelPaymentLink(staff.paymentLink.id);
    const fresh = await this.load(orderId);
    await prisma.order.update({
      where: { id: orderId },
      data: { metadata: withStaffMeta(fresh.metadata, { ...staff, cancelledAt: new Date().toISOString() }) },
    });
    return this.viewOf(orderId);
  }

  public async resendLink(orderId: string, medium: 'sms' | 'email') {
    const order = await this.load(orderId);
    const link = staffMetaOf(order.metadata)?.paymentLink;
    if (!link) throw new ValidationError('This order has no payment link');
    if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.FAILED) {
      throw new ConflictError('This order is no longer waiting for payment');
    }
    if (!(await paymentService.resendPaymentLink(link.id, medium))) {
      throw new AppError('Razorpay could not send the link again', 502, 'PAYMENT_LINK_RESEND_FAILED');
    }
    return this.viewOf(order.id);
  }

  public async get(orderId: string) {
    return this.viewOf(orderId);
  }

  public async list(query: z.infer<typeof staffReportOrderListQuerySchema>) {
    const statusFilter: Prisma.OrderWhereInput =
      query.status === 'WAITING'
        ? { status: { in: [OrderStatus.PENDING, OrderStatus.FAILED] } }
        : query.status === 'PAID'
          ? { paidAt: { not: null } }
          : query.status === 'CANCELLED'
            ? { status: OrderStatus.CANCELLED }
            : {};
    const where: Prisma.OrderWhereInput = {
      metadata: { path: ['staffOrder', 'createdByAdminId'], not: Prisma.AnyNull },
      ...statusFilter,
    };
    const [rows, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.order.count({ where }),
    ]);
    return { items: await this.views(rows), total, page: query.page, pageSize: query.pageSize };
  }
}

export const staffReportOrdersService = new StaffReportOrdersService();
