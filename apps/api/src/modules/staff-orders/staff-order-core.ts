/**
 * Shared by the two "order for customer" admin flows: staff report orders
 * (reports/staff-report-orders.service.ts) and staff product orders
 * (shop-orders/staff-product-orders.service.ts). Customer resolution, manual payment and the
 * `orders.metadata.staffOrder` record live here once.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod/v3";
import { prisma } from "../../services/prisma.service";
import { ConflictError, NotFoundError } from "../../errors/app-error";
import { normalizePhoneNumber } from "../../utils/phone";

export const MANUAL_PAYMENT_METHODS = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CARD",
  "CHEQUE",
  "OTHER",
] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export const manualPaymentSchema = z
  .object({
    method: z.enum(MANUAL_PAYMENT_METHODS),
    /** UPI / bank reference, cheque number, ... */
    reference: z.string().trim().max(200).optional(),
  })
  .strict();

/** Existing customer (userId) or a new one (name and phone; OTP login, no password). */
export const staffCustomerFields = {
  userId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
};
export const STAFF_CUSTOMER_REQUIRED_MESSAGE =
  "Give an existing customer (userId) or a new customer (name and phone)";

/** The four ways a staff order is paid (owner decision 2026-12-02). */
export const staffPaymentSchema = z.discriminatedUnion("option", [
  z.object({
    option: z.literal("PAYMENT_LINK"),
    notifySms: z.boolean().default(true),
    notifyEmail: z.boolean().default(true),
    /** Days the link stays payable (1–30). */
    expiresInDays: z.number().int().min(1).max(30).default(7),
  }),
  z.object({ option: z.literal("MANUAL"), received: manualPaymentSchema }),
  z.object({ option: z.literal("PAY_LATER") }),
  z.object({ option: z.literal("COMPLIMENTARY") }),
]);
export type StaffPaymentOption = z.infer<typeof staffPaymentSchema>["option"];

/** Stored on `orders.metadata.staffOrder`. */
export interface StaffOrderMeta {
  /** Absent on report orders created before product orders existed. */
  kind?: "REPORT" | "PRODUCT";
  createdByAdminId: string;
  createdByName: string | null;
  paymentOption: StaffPaymentOption;
  note: string | null;
  paymentLink?: {
    id: string;
    shortUrl: string;
    expiresAt: string;
    isTestMode: boolean;
  };
  received?: {
    method: ManualPaymentMethod;
    reference: string | null;
    recordedByAdminId: string;
    recordedAt: string;
  };
  cancelledAt?: string;
  /** Product orders: goods given to the customer in person (no shipping; delivered once paid). */
  handedOver?: boolean;
  /** Complimentary product orders: what the order would have cost. */
  listTotalPaise?: number;
  /** Product order shipping amount changed by staff from the server-computed default. */
  shippingOverride?: {
    originalPaise: number;
    overriddenPaise: number;
    adminId: string;
    adminName: string | null;
    recordedAt: string;
  };
}

export interface StaffActor {
  id: string;
}

export function staffMetaOf(
  metadata: Prisma.JsonValue | null,
): StaffOrderMeta | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return null;
  const meta = (metadata as Record<string, unknown>).staffOrder;
  return meta && typeof meta === "object"
    ? (meta as unknown as StaffOrderMeta)
    : null;
}

export function withStaffMeta(
  metadata: Prisma.JsonValue | null,
  staff: StaffOrderMeta,
): Prisma.InputJsonValue {
  const base =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : {};
  return { ...base, staffOrder: staff } as unknown as Prisma.InputJsonValue;
}

export async function staffDisplayName(
  adminId: string,
): Promise<string | null> {
  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { fullName: true, email: true },
  });
  return admin?.fullName?.trim() || admin?.email || null;
}

export interface StaffCustomerInput {
  userId?: string;
  name?: string;
  phone?: string;
  email?: string;
}

/** The order's customer: the selected one, or a new OTP-login customer. */
export async function resolveStaffCustomer(input: StaffCustomerInput) {
  const select = {
    id: true,
    fullName: true,
    phoneNumber: true,
    email: true,
  } as const;
  if (input.userId) {
    const found = await prisma.user.findUnique({
      where: { id: input.userId },
      select,
    });
    if (!found) throw new NotFoundError("Customer not found");
    return { user: found, created: false };
  }
  const phoneNumber = normalizePhoneNumber(input.phone as string);
  const email = input.email || null;
  const clash = await prisma.user.findFirst({
    where: { OR: [{ phoneNumber }, ...(email ? [{ email }] : [])] },
    select: { id: true },
  });
  if (clash) {
    throw new ConflictError(
      "A customer with this phone number or e-mail already exists. Select the existing customer instead.",
    );
  }
  // No passwordHash: the customer logs in with an OTP sent to this phone.
  const user = await prisma.user.create({
    data: {
      fullName: (input.name as string).trim(),
      phoneNumber,
      email,
      role: "USER",
    },
    select,
  });
  return { user, created: true };
}
