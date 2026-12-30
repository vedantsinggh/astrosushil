import {
  InvoiceAllocationStatus,
  LedgerTransactionType,
  OrderStatus,
  PaymentStatus,
  Prisma,
  SalePaymentMethod,
} from "@prisma/client";
import { z } from "zod/v3";
import { prisma } from "../../services/prisma.service";
import { paymentService } from "../../services/payment.service";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../errors/app-error";
import { logger } from "../../utils/logger";
import { settleOrderPaid } from "../commerce/money/settlement";
import { fulfillmentService } from "../fulfillment/fulfillment.service";
import { computeCartFromItems, ComputedCart } from "../cart/cart.service";
import { PRODUCT_INCLUDE, ProductRow } from "../products/product-view";
import { ShippingPolicy } from "../products/shop-pricing";
import {
  manualPaymentSchema,
  resolveStaffCustomer,
  STAFF_CUSTOMER_REQUIRED_MESSAGE,
  staffCustomerFields,
  staffDisplayName,
  staffMetaOf,
  staffPaymentSchema,
  withStaffMeta,
  type StaffActor,
  type StaffOrderMeta,
} from "../staff-orders/staff-order-core";
import {
  buildDraft,
  shopOrdersService,
  ShippingAddressSnapshot,
  snapshotAddress,
} from "./shop-orders.service";

/**
 * Staff order shop products for a customer (admin "Order product for customer"), built like the
 * staff report orders (reports/staff-report-orders.service.ts) and decided by the owner on
 * 2026-12-04 (docs/superpowers/specs/2026-12-04-staff-product-orders-design.md):
 *
 *  - existing customer, or a new OTP-login customer;
 *  - priced by the checkout's own cart pricing (GST, coupon, shipping, India shipping), INR only;
 *  - PAYMENT_LINK / MANUAL / PAY_LATER / COMPLIMENTARY, as report orders;
 *  - "handed over in person": no address and no shipping; delivered as soon as it is paid;
 *  - the customer always gets the normal order messages; staff only choose how a link is sent.
 *
 * Once paid, the order is fulfilled by the same `applyPaidEffects` as a website order.
 */

const itemSchema = z
  .object({
    productId: z.string().uuid(),
    /** Variant row id or code; omitted for a product without variants. */
    variantId: z.string().trim().min(1).max(100).optional(),
    quantity: z.number().int().min(1).max(99),
  })
  .strict();

const newAddressSchema = z
  .object({
    fullName: z.string().trim().min(1).max(100),
    phoneNumber: z.string().trim().min(6).max(20),
    addressLine1: z.string().trim().min(1).max(200),
    addressLine2: z.string().trim().max(200).optional(),
    landmark: z.string().trim().max(200).optional(),
    city: z.string().trim().min(1).max(100),
    state: z.string().trim().min(1).max(100),
    postalCode: z.string().trim().min(3).max(12),
    country: z.string().trim().min(2).max(60).default("India"),
    countryCode: z.string().trim().length(2).toUpperCase().default("IN"),
  })
  .strict();

const addressSchema = z.union([
  z.object({ addressId: z.string().uuid() }).strict(),
  newAddressSchema,
]);

const selectionFields = {
  ...staffCustomerFields,
  items: z.array(itemSchema).min(1).max(50),
  address: addressSchema.optional(),
  /** Goods given to the customer in person: no address, no shipping, delivered once paid. */
  handedOver: z.boolean().default(false),
  couponCode: z.string().trim().min(3).max(20).optional(),
  shippingOverridePaise: z.number().int().min(0).max(2_000_000_000).optional(),
};

export const createStaffProductOrderSchema = z
  .object({
    ...selectionFields,
    payment: staffPaymentSchema,
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.userId) || Boolean(d.name && d.phone), {
    message: STAFF_CUSTOMER_REQUIRED_MESSAGE,
    path: ["userId"],
  })
  .refine((d) => d.payment.option !== "COMPLIMENTARY" || !d.couponCode, {
    message: "A complimentary order has no coupon",
    path: ["payment"],
  });
export type CreateStaffProductOrderInput = z.infer<
  typeof createStaffProductOrderSchema
>;

/**
 * Prices a selection without placing it. The customer is optional (a coupon needs one). While a
 * new address is still being typed, only its `countryCode` is sent.
 */
export const staffProductQuoteSchema = z
  .object({
    ...selectionFields,
    address: z.object({ addressId: z.string().uuid() }).strict().optional(),
    countryCode: z.string().trim().length(2).toUpperCase().optional(),
  })
  .strict();
export type StaffProductQuoteInput = z.infer<typeof staffProductQuoteSchema>;

export const markStaffProductOrderPaidSchema = z
  .object({
    received: manualPaymentSchema,
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type MarkStaffProductOrderPaidInput = z.infer<
  typeof markStaffProductOrderPaidSchema
>;

export const resendStaffProductLinkSchema = z
  .object({ medium: z.enum(["sms", "email"]) })
  .strict();

export const staffProductOrderListQuerySchema = z.object({
  status: z.enum(["ALL", "WAITING", "PAID", "CANCELLED"]).default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** No shipping is charged on goods handed over in person. */
const NO_SHIPPING: ShippingPolicy = { flatPaise: 0, freeFromPaise: null };
const MAX_ORDER_AMOUNT_PAISE = 2_147_483_647;

const ORDER_INCLUDE = {
  items: true,
  shopOrder: true,
  user: {
    select: { id: true, fullName: true, email: true, phoneNumber: true },
  },
} satisfies Prisma.OrderInclude;
type StaffProductOrderRow = Prisma.OrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}>;

function view(
  order: StaffProductOrderRow,
  invoiceNumber: string | null = null,
) {
  const staff = staffMetaOf(order.metadata);
  return {
    id: order.id,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    shopStatus: order.shopOrder?.status ?? null,
    amountPaise: order.amount,
    shippingPaise: order.shippingAmount ?? 0,
    taxPaise: order.taxAmount ?? 0,
    discountPaise: order.discountAmount ?? 0,
    items: order.items.map((i) => {
      const meta = (i.metadata ?? {}) as { variantName?: string | null };
      return {
        title: i.title,
        variantLabel: meta.variantName ?? null,
        quantity: i.quantity,
        totalPaise: i.totalAmount,
      };
    }),
    customer: order.user,
    invoiceNumber,
    handedOver: Boolean(staff?.handedOver),
    shippingOverridePaise: staff?.shippingOverride?.overriddenPaise ?? null,
    defaultShippingPaise: staff?.shippingOverride?.originalPaise ?? null,
    listTotalPaise: staff?.listTotalPaise ?? null,
    paymentOption: staff?.paymentOption ?? null,
    paymentLink: staff?.paymentLink ?? null,
    received: staff?.received ?? null,
    note: staff?.note ?? null,
    createdByName: staff?.createdByName ?? null,
  };
}
export type StaffProductOrderView = ReturnType<typeof view>;

function priceSummary(cart: ComputedCart, shippingOverridePaise?: number) {
  const shippingPaise = shippingOverridePaise ?? cart.priced.shippingPaise;
  const totalPaise =
    cart.priced.totalPaise + shippingPaise - cart.priced.shippingPaise;
  if (totalPaise < 0 || totalPaise > MAX_ORDER_AMOUNT_PAISE) {
    throw new ValidationError(
      "The final order total is outside the supported range",
    );
  }
  return {
    items: cart.lines.map((l) => ({
      productId: l.productId,
      variantKey: l.variantKey,
      title: l.product?.title ?? null,
      variantLabel: l.resolved?.variantLabel ?? null,
      quantity: l.quantity,
      physical: Boolean(l.resolved?.physical),
      unitPricePaise: l.priced?.unitPricePaise ?? null,
      payablePaise: l.priced?.payablePaise ?? null,
      problem: l.problem,
    })),
    hasPhysical: cart.priced.hasPhysical,
    itemsTotalPaise: cart.priced.itemsTotalPaise,
    discountPaise: cart.priced.discountPaise,
    couponCode: cart.appliedCoupon,
    couponError: cart.couponError?.message ?? null,
    taxPaise: cart.priced.taxTotalPaise,
    taxAddedPaise: cart.priced.taxAddedPaise,
    defaultShippingPaise: cart.priced.shippingPaise,
    shippingPaise,
    totalPaise,
  };
}

export class StaffProductOrdersService {
  private async load(orderId: string): Promise<StaffProductOrderRow> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });
    if (!order || !order.shopOrder || !staffMetaOf(order.metadata))
      throw new NotFoundError("Staff product order not found");
    return order;
  }

  private async views(orders: StaffProductOrderRow[]) {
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

  /** The customer's saved delivery addresses, for the admin form. */
  public async addresses(userId: string) {
    return prisma.shippingAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
  }

  /** Prices the selection with the checkout's own cart pricing (nothing is saved). */
  private async price(
    userId: string | null,
    input: Pick<StaffProductQuoteInput, "items" | "couponCode" | "handedOver">,
    countryCode: string | undefined,
  ): Promise<ComputedCart> {
    const ids = [...new Set(input.items.map((i) => i.productId))];
    const products = (await prisma.product.findMany({
      where: { id: { in: ids } },
      include: PRODUCT_INCLUDE,
    })) as ProductRow[];
    const byId = new Map(products.map((p) => [p.id, p]));
    return computeCartFromItems(
      prisma,
      {
        cartId: null,
        // A coupon is checked against the customer; without one no coupon applies.
        userId: userId ?? "",
        couponCode: userId ? (input.couponCode ?? null) : null,
        items: input.items.map((item, index) => ({
          id: String(index),
          productId: item.productId,
          variantKey: item.variantId ?? "",
          quantity: item.quantity,
          product: byId.get(item.productId) ?? null,
        })),
      },
      { countryCode, ...(input.handedOver ? { shipping: NO_SHIPPING } : {}) },
    );
  }

  private assertBuyable(cart: ComputedCart, couponCode: string | undefined) {
    const blocked = cart.lines.find((l) => l.problem !== null);
    if (blocked) {
      const name = blocked.product?.title ?? "A selected product";
      const reason =
        blocked.problem === "OUT_OF_STOCK"
          ? "is out of stock in the quantity chosen"
          : "is not available";
      throw new AppError(`${name} ${reason}`, 409, "CART_ITEM_UNAVAILABLE");
    }
    if (couponCode && !cart.appliedCoupon) {
      throw new AppError(
        cart.couponError?.message ??
          "This coupon cannot be used for this order",
        409,
        "COUPON_NO_LONGER_VALID",
      );
    }
  }

  /** The delivery address: one of the customer's, or a new one saved to the customer's account. */
  private async resolveAddress(
    userId: string,
    address: CreateStaffProductOrderInput["address"],
  ) {
    if (!address) return null;
    if ("addressId" in address) {
      const found = await prisma.shippingAddress.findFirst({
        where: { id: address.addressId, userId },
      });
      if (!found) throw new NotFoundError("Address not found");
      return found;
    }
    const hasAny =
      (await prisma.shippingAddress.count({ where: { userId } })) > 0;
    return prisma.shippingAddress.create({
      data: {
        userId,
        fullName: address.fullName,
        phoneNumber: address.phoneNumber,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2 || null,
        landmark: address.landmark || null,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
        country: address.country,
        countryCode: address.countryCode,
        isDefault: !hasAny,
      },
    });
  }

  public async quote(input: StaffProductQuoteInput) {
    let countryCode = input.countryCode;
    if (input.address) {
      if (!input.userId)
        throw new ValidationError("A saved address needs its customer");
      const found = await prisma.shippingAddress.findFirst({
        where: { id: input.address.addressId, userId: input.userId },
        select: { countryCode: true },
      });
      if (!found) throw new NotFoundError("Address not found");
      countryCode = found.countryCode;
    }
    const cart = await this.price(input.userId ?? null, input, countryCode);
    if (
      input.shippingOverridePaise !== undefined &&
      (!cart.priced.hasPhysical || input.handedOver)
    ) {
      throw new ValidationError(
        "A shipping override is only valid for a shipped physical product order",
      );
    }
    return priceSummary(cart, input.shippingOverridePaise);
  }

  public async create(input: CreateStaffProductOrderInput, actor: StaffActor) {
    const option = input.payment.option;
    const { user, created } = await resolveStaffCustomer(input);

    // Price first without an address to learn whether anything ships.
    const needsAddressCheck = await this.price(user.id, input, undefined);
    this.assertBuyable(needsAddressCheck, input.couponCode);
    const ships = needsAddressCheck.priced.hasPhysical && !input.handedOver;
    if (ships && !input.address)
      throw new ValidationError(
        "A delivery address is required for physical products",
      );

    const address = ships
      ? await this.resolveAddress(user.id, input.address)
      : null;
    const cart = address
      ? await this.price(user.id, input, address.countryCode)
      : needsAddressCheck;
    this.assertBuyable(cart, input.couponCode);
    if (
      input.shippingOverridePaise !== undefined &&
      (!ships || !cart.priced.hasPhysical)
    ) {
      throw new ValidationError(
        "A shipping override is only valid for a shipped physical product order",
      );
    }

    const shippingAddress: ShippingAddressSnapshot | null = address
      ? snapshotAddress(address)
      : null;
    const draft = buildDraft({
      userId: user.id,
      source: "staff",
      lines: cart.lines.map((l) => ({
        resolved: l.resolved!,
        priced: l.priced!,
      })),
      priced: cart.priced,
      couponCode: cart.appliedCoupon,
      shippingAddressId: address?.id ?? null,
      shippingAddress,
      notes: `Product order placed by staff for the customer (${option.toLowerCase().replace("_", " ")})`,
      currency: "INR",
    });

    if (input.shippingOverridePaise !== undefined) {
      const originalPaise = draft.shippingPaise;
      draft.shippingPaise = input.shippingOverridePaise;
      draft.totalPaise += input.shippingOverridePaise - originalPaise;
      if (draft.totalPaise < 0 || draft.totalPaise > MAX_ORDER_AMOUNT_PAISE) {
        throw new ValidationError(
          "The final order total is outside the supported range",
        );
      }
    }

    const staff: StaffOrderMeta = {
      kind: "PRODUCT",
      createdByAdminId: actor.id,
      createdByName: await staffDisplayName(actor.id),
      paymentOption: option,
      note: input.note?.trim() || null,
      handedOver: input.handedOver,
    };
    if (input.shippingOverridePaise !== undefined) {
      staff.shippingOverride = {
        originalPaise: cart.priced.shippingPaise,
        overriddenPaise: input.shippingOverridePaise,
        adminId: actor.id,
        adminName: await staffDisplayName(actor.id),
        recordedAt: new Date().toISOString(),
      };
    }

    if (option === "COMPLIMENTARY") {
      // The whole order is free, shipping included; what it would have cost is kept for records.
      staff.listTotalPaise = draft.totalPaise;
      draft.couponDiscountPaise = draft.itemsTotalPaise;
      draft.shippingPaise = 0;
      draft.taxAddedPaise = 0;
      draft.taxTotalPaise = 0;
      draft.taxablePaise = 0;
      draft.totalPaise = 0;
      draft.items = draft.items.map((i) => ({
        ...i,
        couponDiscountPaise: i.unitPricePaise * i.quantity,
        taxablePaise: 0,
        taxPaise: 0,
        payablePaise: 0,
      }));
    }
    draft.metadata = withStaffMeta(null, staff);

    const order = await shopOrdersService.createFromDraft(draft, {
      gateway: "none",
    });

    if (option !== "COMPLIMENTARY" && order.amount <= 0) {
      await shopOrdersService.cancelUnpaidByStaff(order.id, actor.id);
      throw new ValidationError(
        "The order total is ₹0; choose Complimentary for a free order",
      );
    }

    if (input.payment.option === "PAYMENT_LINK") {
      const payment = input.payment;
      const expiresAt = new Date(
        Date.now() + payment.expiresInDays * 24 * 3600 * 1000,
      );
      const first = draft.items[0];
      const more = draft.items.length - 1;
      try {
        const link = await paymentService.createPaymentLink({
          amountPaise: order.amount,
          referenceId: order.id,
          description: `${first.title}${more > 0 ? ` +${more} more` : ""}`,
          customer: {
            name: user.fullName,
            contact: user.phoneNumber,
            email: user.email,
          },
          notify: {
            sms: payment.notifySms && Boolean(user.phoneNumber),
            email: payment.notifyEmail && Boolean(user.email),
          },
          expireBy: Math.floor(expiresAt.getTime() / 1000),
          notes: { orderId: order.id },
        });
        staff.paymentLink = {
          id: link.id,
          shortUrl: link.shortUrl,
          expiresAt: expiresAt.toISOString(),
          isTestMode: Boolean(link.isTestMode),
        };
        const current = await prisma.order.findUniqueOrThrow({
          where: { id: order.id },
          select: { metadata: true },
        });
        await prisma.order.update({
          where: { id: order.id },
          data: { metadata: withStaffMeta(current.metadata, staff) },
        });
      } catch (err) {
        // No link, no way to pay: the order is cancelled rather than left waiting for nothing.
        await shopOrdersService.cancelUnpaidByStaff(order.id, actor.id);
        throw new AppError(
          err instanceof Error
            ? err.message
            : "The payment link could not be created",
          502,
          "PAYMENT_LINK_FAILED",
        );
      }
    }

    if (input.payment.option === "MANUAL") {
      await this.settle(
        order.id,
        { received: input.payment.received },
        actor,
        user.fullName,
      );
    } else if (option === "COMPLIMENTARY") {
      await this.settle(order.id, null, actor, user.fullName);
    }

    logger.info(
      { orderId: order.id, option, adminId: actor.id },
      "[staff-product-orders] Product order created for a customer",
    );
    return { order: await this.viewOf(order.id), createdUser: created };
  }

  /** Pays the order at once (manual payment or complimentary), as a website payment would. */
  private async settle(
    orderId: string,
    payment: { received: z.infer<typeof manualPaymentSchema> } | null,
    actor: StaffActor,
    customerName: string | null,
  ) {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ status: OrderStatus }>>`
        SELECT status FROM "orders" WHERE id = ${orderId} FOR UPDATE;
      `;
      const status = locked[0]?.status;
      if (status !== OrderStatus.PENDING && status !== OrderStatus.FAILED) {
        throw new ConflictError("This order is no longer unpaid");
      }
      const current = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { metadata: true },
      });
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
          create: {
            orderId,
            saleType: LedgerTransactionType.ORDER,
            status: InvoiceAllocationStatus.NOT_REQUIRED,
          },
        });
      }
      await fulfillmentService.createFulfillmentUnitsForOrder(orderId, tx);
      await shopOrdersService.applyPaidEffects(tx, orderId);
      await fulfillmentService.reconcileOrderFulfillment(orderId, tx);
      await settleOrderPaid(tx, orderId, {}, { customerName });
    });
    // The customer's normal "order confirmed" messages (website channels). Never throws.
    await shopOrdersService.notifyOrderStatus(orderId);
  }

  /** Staff record the customer's payment for a waiting order (customer paid them directly). */
  public async markPaid(
    orderId: string,
    input: MarkStaffProductOrderPaidInput,
    actor: StaffActor,
  ) {
    const order = await this.load(orderId);
    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.FAILED
    ) {
      throw new ConflictError(
        `This order is ${order.status.toLowerCase()}; only an unpaid order can be marked paid`,
      );
    }
    const staff = staffMetaOf(order.metadata) as StaffOrderMeta;
    if (input.note?.trim()) {
      staff.note = [staff.note, input.note.trim()].filter(Boolean).join("\n");
      await prisma.order.update({
        where: { id: orderId },
        data: { metadata: withStaffMeta(order.metadata, staff) },
      });
    }
    await this.settle(
      orderId,
      { received: input.received },
      actor,
      order.user.fullName,
    );
    // The link must not take the money a second time (best effort).
    if (staff.paymentLink)
      await paymentService.cancelPaymentLink(staff.paymentLink.id);
    return this.viewOf(orderId);
  }

  /** Cancels a waiting order and its payment link. */
  public async cancel(orderId: string, actor: StaffActor) {
    const order = await this.load(orderId);
    const staff = staffMetaOf(order.metadata) as StaffOrderMeta;
    await shopOrdersService.cancelUnpaidByStaff(orderId, actor.id);
    if (staff.paymentLink)
      await paymentService.cancelPaymentLink(staff.paymentLink.id);
    const fresh = await this.load(orderId);
    await prisma.order.update({
      where: { id: orderId },
      data: {
        metadata: withStaffMeta(fresh.metadata, {
          ...staff,
          cancelledAt: new Date().toISOString(),
        }),
      },
    });
    return this.viewOf(orderId);
  }

  public async resendLink(orderId: string, medium: "sms" | "email") {
    const order = await this.load(orderId);
    const link = staffMetaOf(order.metadata)?.paymentLink;
    if (!link) throw new ValidationError("This order has no payment link");
    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.FAILED
    ) {
      throw new ConflictError("This order is no longer waiting for payment");
    }
    if (!(await paymentService.resendPaymentLink(link.id, medium))) {
      throw new AppError(
        "Razorpay could not send the link again",
        502,
        "PAYMENT_LINK_RESEND_FAILED",
      );
    }
    return this.viewOf(order.id);
  }

  public async get(orderId: string) {
    return this.viewOf(orderId);
  }

  public async list(query: z.infer<typeof staffProductOrderListQuerySchema>) {
    const statusFilter: Prisma.OrderWhereInput =
      query.status === "WAITING"
        ? { status: { in: [OrderStatus.PENDING, OrderStatus.FAILED] } }
        : query.status === "PAID"
          ? { paidAt: { not: null } }
          : query.status === "CANCELLED"
            ? { status: OrderStatus.CANCELLED }
            : {};
    const where: Prisma.OrderWhereInput = {
      metadata: {
        path: ["staffOrder", "createdByAdminId"],
        not: Prisma.AnyNull,
      },
      shopOrder: { isNot: null },
      ...statusFilter,
    };
    const [rows, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.order.count({ where }),
    ]);
    return {
      items: await this.views(rows),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}

export const staffProductOrdersService = new StaffProductOrdersService();
