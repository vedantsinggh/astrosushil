import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../services/prisma.service";

export const PAYMENT_SEARCH_STATUSES = [
  "ALL",
  "PENDING",
  "PAID",
  "FAILED",
  "AUTHORIZED",
  "CAPTURED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
  "CANCELLED",
] as const;

export type PaymentSearchStatus = (typeof PAYMENT_SEARCH_STATUSES)[number];

export interface PaymentSearchQuery {
  query?: string;
  status: PaymentSearchStatus;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

function utcDateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;

  const range: Prisma.DateTimeFilter = {};
  if (from) range.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) {
    const nextDay = new Date(`${to}T00:00:00.000Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    range.lt = nextDay;
  }
  return range;
}

function statusWhere(status: PaymentSearchStatus): Prisma.OrderWhereInput | undefined {
  switch (status) {
    case "ALL":
      return undefined;
    case "PENDING":
      return { paymentStatus: PaymentStatus.PENDING };
    case "PAID":
    case "CAPTURED":
      return {
        OR: [
          { paymentStatus: PaymentStatus.CAPTURED },
          { status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED] } },
        ],
      };
    case "FAILED":
      return {
        OR: [
          { paymentStatus: PaymentStatus.FAILED },
          { status: OrderStatus.FAILED },
        ],
      };
    case "AUTHORIZED":
      return { paymentStatus: PaymentStatus.AUTHORIZED };
    case "REFUNDED":
      return { paymentStatus: PaymentStatus.REFUNDED };
    case "PARTIALLY_REFUNDED":
      return { paymentStatus: PaymentStatus.PARTIALLY_REFUNDED };
    case "CANCELLED":
      return { status: OrderStatus.CANCELLED };
  }
}

function customerName(user: {
  fullName: string | null;
  customerProfile: { firstName: string | null; lastName: string | null } | null;
}): string | null {
  const profileName = [
    user.customerProfile?.firstName,
    user.customerProfile?.lastName,
  ]
    .filter(Boolean)
    .join(" ");
  return user.fullName || profileName || null;
}

export class PaymentAdminSearchService {
  public async search(query: PaymentSearchQuery) {
    const text = query.query?.trim();
    const invoiceOrderIds = text
      ? await prisma.invoice.findMany({
          where: {
            number: { contains: text, mode: "insensitive" },
            orderId: { not: null },
          },
          select: { orderId: true },
          take: 100,
        })
      : [];

    const searchWhere: Prisma.OrderWhereInput | undefined = text
      ? {
          OR: [
            { id: { contains: text, mode: "insensitive" } },
            { razorpayOrderId: { contains: text, mode: "insensitive" } },
            { razorpayPaymentId: { contains: text, mode: "insensitive" } },
            {
              user: {
                is: {
                  OR: [
                    { fullName: { contains: text, mode: "insensitive" } },
                    { email: { contains: text, mode: "insensitive" } },
                    { phoneNumber: { contains: text } },
                    {
                      customerProfile: {
                        is: {
                          OR: [
                            { firstName: { contains: text, mode: "insensitive" } },
                            { lastName: { contains: text, mode: "insensitive" } },
                          ],
                        },
                      },
                    },
                  ],
                },
              },
            },
            ...(invoiceOrderIds.flatMap((invoice) =>
              invoice.orderId ? [{ id: invoice.orderId }] : [],
            )),
          ],
        }
      : undefined;

    const createdAt = utcDateRange(query.from, query.to);
    const where: Prisma.OrderWhereInput = {
      ...(statusWhere(query.status) ?? {}),
      ...(createdAt ? { createdAt } : {}),
      ...(searchWhere ? { AND: [searchWhere] } : {}),
    };

    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          razorpayOrderId: true,
          razorpayPaymentId: true,
          amount: true,
          currency: true,
          paidAmountMinor: true,
          paidCurrency: true,
          status: true,
          paymentStatus: true,
          paymentMethod: true,
          createdAt: true,
          automaticReconciliationAttemptCount: true,
          automaticReconciliationLastCheckedAt: true,
          automaticReconciliationNextCheckAt: true,
          automaticReconciliationComplete: true,
          user: {
            select: {
              fullName: true,
              email: true,
              phoneNumber: true,
              customerProfile: {
                select: { firstName: true, lastName: true },
              },
            },
          },
          items: { select: { itemType: true, title: true, quantity: true } },
        },
      }),
    ]);

    const orderIds = orders.map((order) => order.id);
    const resources = orderIds.map((id) => `Order:${id}`);
    const [invoices, transactions, auditRows] = orderIds.length
      ? await Promise.all([
          prisma.invoice.findMany({
            where: { orderId: { in: orderIds } },
            select: { orderId: true, number: true },
          }),
          prisma.paymentTransaction.findMany({
            where: { orderId: { in: orderIds } },
            orderBy: { createdAt: "desc" },
            take: query.pageSize * 5,
            select: {
              id: true,
              orderId: true,
              status: true,
              amountMinor: true,
              currency: true,
              gatewayOrderId: true,
              gatewayPaymentId: true,
              createdAt: true,
            },
          }),
          prisma.auditLog.findMany({
            where: {
              resource: { in: resources },
              action: {
                in: [
                  "PAYMENT_STATUS_CHECK",
                  "PAYMENT_STATUS_CHECK_PENDING",
                  "PAYMENT_STATUS_CHECK_FAILED",
                  "PAYMENT_VERIFY_SYNC",
                  "PAYMENT_VERIFY_SYNC_PENDING",
                  "PAYMENT_VERIFY_SYNC_FAILED",
                ],
              },
            },
            orderBy: { createdAt: "desc" },
            take: query.pageSize * 5,
            select: {
              id: true,
              resource: true,
              action: true,
              details: true,
              createdAt: true,
            },
          }),
        ])
      : [[], [], []];

    const invoiceByOrderId = new Map(
      invoices.flatMap((invoice) =>
        invoice.orderId ? [[invoice.orderId, invoice.number] as const] : [],
      ),
    );
    const transactionsByOrderId = new Map<string, typeof transactions>();
    for (const transaction of transactions) {
      if (!transaction.orderId) continue;
      const current = transactionsByOrderId.get(transaction.orderId) ?? [];
      if (current.length < 5) current.push(transaction);
      transactionsByOrderId.set(transaction.orderId, current);
    }
    const auditByOrderId = new Map<string, typeof auditRows>();
    for (const audit of auditRows) {
      const orderId = audit.resource?.startsWith("Order:")
        ? audit.resource.slice("Order:".length)
        : null;
      if (!orderId) continue;
      const current = auditByOrderId.get(orderId) ?? [];
      if (current.length < 10) current.push(audit);
      auditByOrderId.set(orderId, current);
    }

    return {
      items: orders.map((order) => ({
        id: order.id,
        orderNumber: invoiceByOrderId.get(order.id) ?? order.id,
        invoiceNumber: invoiceByOrderId.get(order.id) ?? null,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: order.razorpayPaymentId,
        amount: order.amount,
        currency: order.currency,
        paidAmountMinor: order.paidAmountMinor,
        paidCurrency: order.paidCurrency,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        createdAt: order.createdAt,
        customer: {
          name: customerName(order.user),
          email: order.user.email,
          mobile: order.user.phoneNumber,
        },
        orderTypes: [...new Set(order.items.map((item) => item.itemType))],
        automaticReconciliation: {
          attemptCount: order.automaticReconciliationAttemptCount,
          lastCheckedAt: order.automaticReconciliationLastCheckedAt,
          nextCheckAt: order.automaticReconciliationNextCheckAt,
          complete: order.automaticReconciliationComplete,
        },
        paymentAttempts: transactionsByOrderId.get(order.id) ?? [],
        reconciliationHistory: auditByOrderId.get(order.id) ?? [],
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }
}

export const paymentAdminSearchService = new PaymentAdminSearchService();
