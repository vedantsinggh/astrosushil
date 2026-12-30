/**
 * Staff product orders (admin "Order product for customer", spec
 * docs/superpowers/specs/2026-12-04-staff-product-orders-design.md) against a substituted
 * database, gateway and messaging. The harness is the one of shop-services.test.ts.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => {
  type Fn = ReturnType<typeof vi.fn>;
  const models = new Map<string, Record<string, Fn>>();
  const model = (name: string) => {
    if (!models.has(name)) {
      models.set(
        name,
        new Proxy({} as Record<string, Fn>, {
          get: (target, key: string | symbol) =>
            typeof key === "string" && key !== "then"
              ? (target[key] ??= vi.fn())
              : undefined,
        }),
      );
    }
    return models.get(name)!;
  };
  const roots: Record<string, Fn> = {};
  const prisma: any = new Proxy(
    {},
    {
      get: (_t, key: string | symbol) => {
        // Not a model: symbols (inspection, equality) and the thenable probe of `await`.
        if (
          typeof key !== "string" ||
          key === "then" ||
          key === "toJSON" ||
          key === "asymmetricMatch"
        )
          return undefined;
        if (key === "$transaction")
          return (roots[key] ??= vi.fn(async (fn: (tx: unknown) => unknown) =>
            fn(prisma),
          ));
        if (key.startsWith("$")) return (roots[key] ??= vi.fn(async () => []));
        return model(key);
      },
    },
  );
  const reset = () => {
    for (const m of models.values())
      for (const fn of Object.values(m)) fn.mockReset();
    for (const [key, fn] of Object.entries(roots)) {
      fn.mockReset();
      if (key === "$transaction")
        fn.mockImplementation(async (cb: (tx: unknown) => unknown) =>
          cb(prisma),
        );
      else fn.mockImplementation(async () => []);
    }
  };
  return {
    prisma,
    reset,
    paymentService: {
      createRazorpayOrder: vi.fn(),
      verifyCheckoutSignature: vi.fn(),
      fetchRazorpayPayment: vi.fn(),
      verifySignature: vi.fn(),
      createPaymentLink: vi.fn(),
      cancelPaymentLink: vi.fn(),
      resendPaymentLink: vi.fn(),
    },
    settleOrderPaid: vi.fn(),
    transactionsService: { recordAttempt: vi.fn(), markOrderFailed: vi.fn() },
    fulfillmentService: {
      createFulfillmentUnitsForOrder: vi.fn(),
      reconcileOrderFulfillment: vi.fn(),
      reconcileFulfillmentUnit: vi.fn(),
    },
    notificationService: { sendNotification: vi.fn() },
    notificationEvents: {
      orderConfirmed: vi.fn(),
      digitalOrderConfirmed: vi.fn(),
    },
    adminService: {
      logAction: vi.fn(),
      getProfile: vi.fn(),
      suspendUser: vi.fn(),
      activateUser: vi.fn(),
    },
    featureAccess: { isUserSuspended: vi.fn(async () => false) },
    storage: {
      getSignedDownloadUrl: vi.fn(
        async (key: string) => `https://signed.example.test/${key}?sig=1`,
      ),
    },
    refs: {
      validateUploadedRef: vi.fn(),
      deleteUploadedObject: vi.fn(),
      getUploadedFileSignedUrl: vi.fn(
        async (key: string) =>
          `https://signed.example.test/managed/${key}?sig=1`,
      ),
      resolveManagedKey: vi.fn((key: string) =>
        key.startsWith("private/") ? key : null,
      ),
    },
    quoteCheckout: vi.fn(async (paise: number, currency: unknown) => ({
      currency: (currency as string) || "INR",
      amountMinor: currency === "USD" ? Math.round(paise / 85) : paise,
      exchangeRate: currency === "USD" ? "0.0117647059" : "1.0000000000",
      baseAmountPaise: paise,
    })),
  };
});

vi.mock("../../src/services/prisma.service", () => ({ prisma: mocks.prisma }));
vi.mock("../../src/services/payment.service", () => ({
  paymentService: mocks.paymentService,
}));
vi.mock("../../src/modules/commerce/money/settlement", () => ({
  settleOrderPaid: mocks.settleOrderPaid,
}));
vi.mock("../../src/modules/commerce/money/checkout", () => ({
  quoteCheckout: mocks.quoteCheckout,
}));
vi.mock("../../src/modules/transactions/transactions.service", () => ({
  transactionsService: mocks.transactionsService,
}));
vi.mock("../../src/modules/fulfillment/fulfillment.service", () => ({
  fulfillmentService: mocks.fulfillmentService,
}));
vi.mock("../../src/modules/notifications/notification.service", () => ({
  notificationService: mocks.notificationService,
}));
vi.mock("../../src/modules/notifications/notification.events", () => ({
  notificationEvents: mocks.notificationEvents,
}));
vi.mock("../../src/modules/admin/admin.service", () => ({
  adminService: mocks.adminService,
}));
vi.mock("../../src/modules/admin/rbac/check-permission", () => ({
  checkPermission: () => async () => undefined,
}));
vi.mock("../../src/services/feature-access.service", () => ({
  featureAccessService: mocks.featureAccess,
}));
vi.mock("../../src/services/storage.service", () => ({
  storageService: mocks.storage,
}));
vi.mock("../../src/services/storage/storage-refs", () => mocks.refs);
vi.mock("../../src/modules/payments/razorpay-public-key", () => ({
  getRazorpayPublicKeyId: () => "rzp_test_key",
}));

import { ProductType } from "@prisma/client";
import { shopOrdersService } from "../../src/modules/shop-orders/shop-orders.service";
import {
  createStaffProductOrderSchema,
  staffProductOrdersService,
} from "../../src/modules/shop-orders/staff-product-orders.service";
import { resolveStaffCustomer } from "../../src/modules/staff-orders/staff-order-core";

const db = mocks.prisma;
const NOW = new Date("2026-12-04T06:00:00Z");
const ACTOR = { id: "admin-1" };
const CUSTOMER = {
  id: "22222222-2222-4222-8222-222222222222",
  fullName: "Asha Verma",
  phoneNumber: "+919800000001",
  email: "asha@example.test",
};
const HERB_ID = "33333333-3333-4333-8333-333333333333";
const ADDR_ID = "44444444-4444-4444-8444-444444444444";

function productRow(overrides: Record<string, unknown> = {}) {
  return {
    id: HERB_ID,
    slug: "herb",
    catalogId: "herb",
    title: "Herb",
    hindiTitle: null,
    description: null,
    hindiDescription: null,
    category: "PHYSICAL_HERB",
    productType: ProductType.PHYSICAL,
    mrp: 100000,
    price: 100000,
    currency: "INR",
    stock: 5,
    isAvailable: true,
    requiresShipping: true,
    imageUrl: null,
    galleryImages: [],
    variants: null,
    metadata: null,
    createdAt: NOW,
    updatedAt: NOW,
    thumbnailUrl: null,
    thumbnailKey: null,
    discountType: "PERCENTAGE",
    discountValue: 0,
    hasVariants: false,
    gstEnabled: true,
    gstRateBp: 1800,
    gstInclusive: true,
    isPublished: true,
    keywords: [],
    variantRows: [],
    categoryRef: null,
    indiaShipping: "STANDARD",
    ...overrides,
  };
}

const ADDRESS = {
  id: ADDR_ID,
  userId: CUSTOMER.id,
  fullName: "Asha Verma",
  phoneNumber: "+919800000001",
  postalCode: "226001",
  state: "Uttar Pradesh",
  city: "Lucknow",
  addressLine1: "12 Hazratganj",
  addressLine2: null,
  landmark: null,
  country: "India",
  countryCode: "IN",
};

/** The order as the database holds it after the latest write. */
let stored: Record<string, any>;

function input(overrides: Record<string, unknown> = {}) {
  return createStaffProductOrderSchema.parse({
    userId: CUSTOMER.id,
    items: [{ productId: HERB_ID, quantity: 1 }],
    address: { addressId: ADDR_ID },
    payment: { option: "MANUAL", received: { method: "CASH" } },
    ...overrides,
  });
}

beforeEach(() => {
  mocks.reset();
  for (const group of [
    mocks.paymentService,
    mocks.transactionsService,
    mocks.fulfillmentService,
    mocks.notificationEvents,
  ]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  mocks.settleOrderPaid.mockReset();
  shopOrdersService.configure({
    gateway: { createOrder: vi.fn(async () => ({ id: "order_gw_1" })) },
    notifier: { orderConfirmed: mocks.notificationEvents.orderConfirmed },
  });

  db.user.findUnique.mockResolvedValue(CUSTOMER);
  db.product.findMany.mockResolvedValue([productRow()]);
  db.shippingAddress.findFirst.mockResolvedValue(ADDRESS);
  db.$queryRaw.mockImplementation(async () => [
    { status: stored?.status ?? "PENDING" },
  ]);

  stored = {};
  db.order.create.mockImplementation(
    async ({ data }: { data: Record<string, any> }) => {
      stored = {
        id: "o1",
        ...data,
        createdAt: NOW,
        updatedAt: NOW,
        paidAt: null,
        shippingAddress: null,
        items: data.items.create.map(
          (i: Record<string, unknown>, n: number) => ({
            id: `oi${n}`,
            itemType: "PRODUCT",
            ...i,
          }),
        ),
        user: CUSTOMER,
      };
      return stored;
    },
  );
  db.shopOrder.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => {
      stored.shopOrder = {
        id: "s1",
        paidEffectsApplied: false,
        stockRestored: false,
        cancelledAt: null,
        ...data,
      };
      return stored.shopOrder;
    },
  );
  db.shopOrder.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => {
      stored.shopOrder = { ...stored.shopOrder, ...data };
      return stored.shopOrder;
    },
  );
  db.order.update.mockImplementation(
    async ({ data }: { data: Record<string, any> }) => {
      stored = { ...stored, ...data };
      return stored;
    },
  );
  db.order.findUnique.mockImplementation(async () => stored);
  db.order.findUniqueOrThrow.mockImplementation(async () => stored);
  db.order.findFirst.mockImplementation(async () => stored);
  db.invoice.findMany.mockResolvedValue([]);
  db.product.findFirst.mockResolvedValue(productRow());
  db.product.updateMany.mockResolvedValue({ count: 1 });
  db.couponRedemption.findUnique.mockResolvedValue(null);
});

describe("customer of a staff order", () => {
  it("uses the selected customer, or creates a new OTP-login one", async () => {
    expect(await resolveStaffCustomer({ userId: CUSTOMER.id })).toEqual({
      user: CUSTOMER,
      created: false,
    });

    db.user.findFirst.mockResolvedValue(null);
    db.user.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: "new-u",
        ...data,
      }),
    );
    const created = await resolveStaffCustomer({
      name: " Ravi ",
      phone: "9800000002",
    });
    expect(created.created).toBe(true);
    const data = db.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ fullName: "Ravi", role: "USER" });
    expect(data).not.toHaveProperty("passwordHash");
  });

  it("refuses an unknown customer and a phone that is already registered", async () => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(
      resolveStaffCustomer({ userId: CUSTOMER.id }),
    ).rejects.toMatchObject({ statusCode: 404 });
    db.user.findFirst.mockResolvedValue({ id: "other" });
    await expect(
      resolveStaffCustomer({ name: "Ravi", phone: "9800000001" }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("staff product orders", () => {
  it("manual payment: order without a gateway order, paid at once, fulfilled and confirmed to the customer", async () => {
    const gateway = { createOrder: vi.fn() };
    shopOrdersService.configure({ gateway });

    const { order, createdUser } = await staffProductOrdersService.create(
      input(),
      ACTOR,
    );

    expect(gateway.createOrder).not.toHaveBeenCalled();
    const created = db.order.create.mock.calls[0][0].data;
    expect(created.razorpayOrderId).toMatch(/^manual_/);
    expect(created).toMatchObject({
      amount: 150000,
      shippingAmount: 50000,
      paidCurrency: "INR",
      paidAmountMinor: 150000,
      paymentMethod: "MANUAL",
    });
    expect(created.metadata.staffOrder).toMatchObject({
      kind: "PRODUCT",
      createdByAdminId: "admin-1",
      paymentOption: "MANUAL",
      handedOver: false,
    });
    expect(db.shopOrder.create.mock.calls[0][0].data).toMatchObject({
      source: "staff",
      orderType: "physical",
    });
    expect(stored.status).toBe("PAID");
    expect(stored.metadata.staffOrder.received).toMatchObject({
      method: "CASH",
      recordedByAdminId: "admin-1",
    });
    expect(db.product.updateMany).toHaveBeenCalled(); // stock taken by applyPaidEffects
    expect(stored.shopOrder.status).toBe("PLACED");
    expect(mocks.settleOrderPaid).toHaveBeenCalledTimes(1);
    expect(mocks.notificationEvents.orderConfirmed).toHaveBeenCalled();
    expect(createdUser).toBe(false);
    expect(order).toMatchObject({
      id: "o1",
      paymentOption: "MANUAL",
      amountPaise: 150000,
    });
  });

  it("handed over in person: no address, no shipping, delivered once paid", async () => {
    await staffProductOrdersService.create(
      input({ address: undefined, handedOver: true }),
      ACTOR,
    );
    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      amount: 100000,
      shippingAmount: 0,
      shippingAddressId: null,
    });
    expect(stored.shopOrder.status).toBe("DELIVERED");
    expect(stored.deliveredAt).toBeInstanceOf(Date);
  });

  it("needs an address for goods that ship, and it must be the customer own", async () => {
    await expect(
      staffProductOrdersService.create(input({ address: undefined }), ACTOR),
    ).rejects.toMatchObject({ statusCode: 400 });
    db.shippingAddress.findFirst.mockResolvedValue(null);
    await expect(
      staffProductOrdersService.create(input(), ACTOR),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(db.shippingAddress.findFirst.mock.calls[0][0].where).toEqual({
      id: ADDR_ID,
      userId: CUSTOMER.id,
    });
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("saves a new address typed by staff to the customer", async () => {
    db.shippingAddress.count.mockResolvedValue(0);
    db.shippingAddress.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: ADDR_ID,
        ...data,
      }),
    );
    const address = {
      fullName: "Asha Verma",
      phoneNumber: "9800000001",
      addressLine1: "1 MG Road",
      city: "Pune",
      state: "Maharashtra",
      postalCode: "411001",
    };
    await staffProductOrdersService.create(input({ address }), ACTOR);
    expect(db.shippingAddress.create.mock.calls[0][0].data).toMatchObject({
      userId: CUSTOMER.id,
      countryCode: "IN",
      isDefault: true,
    });
  });

  it("refuses an out-of-stock product without creating an order", async () => {
    await expect(
      staffProductOrdersService.create(
        input({ items: [{ productId: HERB_ID, quantity: 9 }] }),
        ACTOR,
      ),
    ).rejects.toMatchObject({
      code: "CART_ITEM_UNAVAILABLE",
    });
    db.product.findMany.mockResolvedValue([]);
    await expect(
      staffProductOrdersService.create(input(), ACTOR),
    ).rejects.toMatchObject({ code: "CART_ITEM_UNAVAILABLE" });
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it("India shipping of the product applies to an Indian address", async () => {
    db.product.findMany.mockResolvedValue([
      productRow({ indiaShipping: "FREE" }),
    ]);
    const quote = await staffProductOrdersService.quote({
      userId: CUSTOMER.id,
      items: [{ productId: HERB_ID, quantity: 1 }],
      address: { addressId: ADDR_ID },
      handedOver: false,
    });
    expect(quote).toMatchObject({
      shippingPaise: 0,
      totalPaise: 100000,
      hasPhysical: true,
    });
  });

  it("quotes the server-calculated default and an optional shipping override separately", async () => {
    const quote = await staffProductOrdersService.quote({
      userId: CUSTOMER.id,
      items: [{ productId: HERB_ID, quantity: 1 }],
      address: { addressId: ADDR_ID },
      handedOver: false,
      shippingOverridePaise: 0,
    });

    expect(quote).toMatchObject({
      defaultShippingPaise: 50000,
      shippingPaise: 0,
      totalPaise: 100000,
    });
  });

  it("allows a staff shipping override of zero and uses it for the order total and payment link", async () => {
    mocks.paymentService.createPaymentLink.mockResolvedValue({
      id: "plink-free-shipping",
      shortUrl: "https://rzp.io/l/free",
      isTestMode: true,
    });
    const { order } = await staffProductOrdersService.create(
      input({
        shippingOverridePaise: 0,
        payment: {
          option: "PAYMENT_LINK",
          notifySms: false,
          notifyEmail: false,
          expiresInDays: 7,
        },
      }),
      ACTOR,
    );

    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ amount: 100000, shippingAmount: 0 });
    expect(mocks.paymentService.createPaymentLink).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaise: 100000 }),
    );
    expect(created.metadata.staffOrder.shippingOverride).toMatchObject({
      originalPaise: 50000,
      overriddenPaise: 0,
      adminId: ACTOR.id,
    });
    expect(order).toMatchObject({
      amountPaise: 100000,
      shippingPaise: 0,
      defaultShippingPaise: 50000,
      shippingOverridePaise: 0,
    });
  });

  it("uses the shipping override for an already-received payment and the paid order amount", async () => {
    const { order } = await staffProductOrdersService.create(
      input({
        shippingOverridePaise: 10000,
        payment: {
          option: "MANUAL",
          received: { method: "UPI", reference: "UTR-123" },
        },
      }),
      ACTOR,
    );

    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      amount: 110000,
      shippingAmount: 10000,
      paidAmountMinor: 110000,
    });
    expect(stored.amount).toBe(110000);
    expect(order).toMatchObject({ amountPaise: 110000, shippingPaise: 10000 });
    expect(stored.metadata.staffOrder.received).toMatchObject({
      method: "UPI",
      reference: "UTR-123",
    });
  });

  it("applies a nonzero shipping override to pay later orders without trusting a client total", async () => {
    const { order } = await staffProductOrdersService.create(
      input({ shippingOverridePaise: 25000, payment: { option: "PAY_LATER" } }),
      ACTOR,
    );

    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      amount: 125000,
      shippingAmount: 25000,
      taxAmount: 15254,
    });
    expect(order).toMatchObject({ amountPaise: 125000, shippingPaise: 25000 });
    expect(created.metadata.staffOrder.shippingOverride).toMatchObject({
      originalPaise: 50000,
      overriddenPaise: 25000,
    });
  });

  it("rejects negative, fractional, oversized, or inapplicable shipping overrides", async () => {
    expect(() =>
      createStaffProductOrderSchema.parse({
        userId: CUSTOMER.id,
        items: [{ productId: HERB_ID, quantity: 1 }],
        shippingOverridePaise: -1,
        payment: { option: "PAY_LATER" },
      }),
    ).toThrow();
    expect(() =>
      createStaffProductOrderSchema.parse({
        userId: CUSTOMER.id,
        items: [{ productId: HERB_ID, quantity: 1 }],
        shippingOverridePaise: 50.5,
        payment: { option: "PAY_LATER" },
      }),
    ).toThrow();
    expect(() =>
      createStaffProductOrderSchema.parse({
        userId: CUSTOMER.id,
        items: [{ productId: HERB_ID, quantity: 1 }],
        shippingOverridePaise: 2_000_000_001,
        payment: { option: "PAY_LATER" },
      }),
    ).toThrow();

    await expect(
      staffProductOrdersService.create(
        input({
          shippingOverridePaise: 0,
          handedOver: true,
          address: undefined,
        }),
        ACTOR,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("retains the overridden charge in the complimentary order record while keeping the payable total at zero", async () => {
    await staffProductOrdersService.create(
      input({ shippingOverridePaise: 0, payment: { option: "COMPLIMENTARY" } }),
      ACTOR,
    );
    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      amount: 0,
      shippingAmount: 0,
      taxAmount: 0,
    });
    expect(created.metadata.staffOrder).toMatchObject({
      listTotalPaise: 100000,
      shippingOverride: {
        originalPaise: 50000,
        overriddenPaise: 0,
        adminId: ACTOR.id,
      },
    });
  });

  it("payment link: the order waits and Razorpay sends the link as staff chose", async () => {
    mocks.paymentService.createPaymentLink.mockResolvedValue({
      id: "plink_1",
      shortUrl: "https://rzp.io/l/x",
      isTestMode: true,
    });
    const { order } = await staffProductOrdersService.create(
      input({
        payment: {
          option: "PAYMENT_LINK",
          notifySms: true,
          notifyEmail: false,
          expiresInDays: 3,
        },
      }),
      ACTOR,
    );
    const link = mocks.paymentService.createPaymentLink.mock.calls[0][0];
    expect(link).toMatchObject({
      amountPaise: 150000,
      referenceId: "o1",
      description: "Herb",
      notify: { sms: true, email: false },
    });
    expect(stored.status).toBe("PENDING");
    expect(order.paymentLink).toMatchObject({
      id: "plink_1",
      shortUrl: "https://rzp.io/l/x",
    });
    expect(mocks.settleOrderPaid).not.toHaveBeenCalled();
  });

  it("cancels the order when the payment link cannot be made", async () => {
    mocks.paymentService.createPaymentLink.mockRejectedValue(
      new Error("Razorpay is down"),
    );
    await expect(
      staffProductOrdersService.create(
        input({ payment: { option: "PAYMENT_LINK" } }),
        ACTOR,
      ),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "PAYMENT_LINK_FAILED",
    });
    expect(stored.status).toBe("CANCELLED");
  });

  it("pay later waits unpaid; staff mark it paid later, which cancels nothing twice", async () => {
    await staffProductOrdersService.create(
      input({ payment: { option: "PAY_LATER" } }),
      ACTOR,
    );
    expect(stored.status).toBe("PENDING");
    const paid = await staffProductOrdersService.markPaid(
      "o1",
      { received: { method: "UPI", reference: "UTR1" } },
      ACTOR,
    );
    expect(paid.status).toBe("PAID");
    expect(paid.received).toMatchObject({ method: "UPI", reference: "UTR1" });
    await expect(
      staffProductOrdersService.markPaid(
        "o1",
        { received: { method: "UPI" } },
        ACTOR,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("complimentary: the whole order is free, not invoiced, and its list price is kept", async () => {
    await staffProductOrdersService.create(
      input({ payment: { option: "COMPLIMENTARY" } }),
      ACTOR,
    );
    const created = db.order.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      amount: 0,
      shippingAmount: 0,
      taxAmount: 0,
    });
    expect(created.metadata.staffOrder.listTotalPaise).toBe(150000);
    expect(db.invoice.upsert.mock.calls[0][0].create).toMatchObject({
      saleType: "ORDER",
      status: "NOT_REQUIRED",
    });
    expect(stored.status).toBe("PAID");
  });

  it("a ₹0 order that is not complimentary is refused and cancelled", async () => {
    db.product.findMany.mockResolvedValue([
      productRow({
        price: 0,
        mrp: 0,
        requiresShipping: false,
        productType: ProductType.DIGITAL,
        stock: -1,
      }),
    ]);
    await expect(
      staffProductOrdersService.create(
        input({ address: undefined, payment: { option: "PAY_LATER" } }),
        ACTOR,
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(stored.status).toBe("CANCELLED");
  });

  it("cancelling a waiting order also cancels its payment link; a paid order cannot be cancelled here", async () => {
    mocks.paymentService.createPaymentLink.mockResolvedValue({
      id: "plink_2",
      shortUrl: "https://rzp.io/l/y",
    });
    await staffProductOrdersService.create(
      input({ payment: { option: "PAYMENT_LINK" } }),
      ACTOR,
    );
    const view = await staffProductOrdersService.cancel("o1", ACTOR);
    expect(mocks.paymentService.cancelPaymentLink).toHaveBeenCalledWith(
      "plink_2",
    );
    expect(view.status).toBe("CANCELLED");

    stored.status = "PAID";
    await expect(
      staffProductOrdersService.cancel("o1", ACTOR),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
