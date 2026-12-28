import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requiredPermission: vi.fn(),
  audit: vi.fn(),
  findUnique: vi.fn(),
  findUniqueOrThrow: vi.fn(),
  saveDestination: vi.fn(),
  removeDestination: vi.fn(),
}));

vi.mock("../admin/rbac/check-permission", () => ({
  checkPermission:
    (permission: string) =>
    async (request: {
      headers: Record<string, string | string[] | undefined>;
    }) => {
      mocks.requiredPermission(permission);
      if (request.headers["x-test-permission"] !== permission) {
        throw Object.assign(new Error("Permission denied"), {
          statusCode: 403,
        });
      }
    },
}));

vi.mock("../products/shop-http", () => ({
  adminActor: async () => ({
    id: "admin-test-id",
    email: "admin@example.invalid",
  }),
  audit: mocks.audit,
}));

vi.mock("../../services/prisma.service", () => ({
  prisma: {
    merchantShippingDestination: {
      findUnique: mocks.findUnique,
      findUniqueOrThrow: mocks.findUniqueOrThrow,
    },
  },
}));

vi.mock("./merchant.service", () => ({
  merchantService: {
    overview: vi.fn(),
    listProducts: vi.fn(),
    listShippingDestinations: vi.fn(),
    saveShippingDestination: mocks.saveDestination,
    removeShippingDestination: mocks.removeDestination,
    enqueue: vi.fn(),
    dryRun: vi.fn(),
    retryFailed: vi.fn(),
    setPaused: vi.fn(),
    refreshStatuses: vi.fn(),
  },
  isIso3166Alpha2CountryCode: (countryCode: string) => countryCode === "CA",
  microsToInrShippingPrice: (micros: bigint | null) =>
    micros === null ? null : `${Number(micros) / 1_000_000}`,
}));

import { merchantRoutes } from "./merchant.routes";

async function createApp() {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.user = { id: "admin-test-id", role: "ADMIN" };
  });
  app.decorate("authorize", () => async () => undefined);
  await app.register(merchantRoutes);
  return app;
}

const oldDestination = {
  countryCode: "CA",
  shippingService: null,
  shippingPriceMicros: null,
  enabled: false,
  verifiedAt: null,
  verifiedByAdminId: null,
  verificationNote: null,
  removalRequestedAt: null,
  removalCompletedAt: null,
};

describe("Merchant destination Admin routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUnique.mockResolvedValue(null);
    mocks.findUniqueOrThrow.mockResolvedValue(null);
    mocks.saveDestination.mockResolvedValue(oldDestination);
    mocks.removeDestination.mockResolvedValue(true);
  });

  it("requires Merchant manage permission and audits creation with actor and country values", async () => {
    const app = await createApp();
    try {
      const denied = await app.inject({
        method: "POST",
        url: "/google-merchant/shipping-destinations",
        payload: { countryCode: "CA" },
      });
      expect(denied.statusCode).toBe(403);

      const created = await app.inject({
        method: "POST",
        url: "/google-merchant/shipping-destinations",
        headers: { "x-test-permission": "merchant:manage" },
        payload: { countryCode: "CA" },
      });
      expect(created.statusCode).toBe(201);
      expect(mocks.saveDestination).toHaveBeenCalledWith({
        countryCode: "CA",
        shippingService: null,
        shippingPriceInr: null,
        enabled: false,
        verified: false,
        verifiedByAdminId: null,
        verificationNote: null,
      });
      expect(mocks.audit).toHaveBeenCalledWith(
        expect.objectContaining({ id: "admin-test-id" }),
        "MERCHANT_COUNTRY_CREATED",
        "MerchantShippingDestination:CA",
        expect.stringContaining('"countryCode":"CA"'),
      );
    } finally {
      await app.close();
    }
  });

  it("rejects duplicate destination creation without overwriting verified values", async () => {
    mocks.findUnique.mockResolvedValue({
      ...oldDestination,
      enabled: true,
      shippingService: "Existing service",
      shippingPriceMicros: 500000000n,
      verifiedAt: new Date("2026-12-28T00:00:00.000Z"),
      verifiedByAdminId: "existing-admin",
      verificationNote: "Existing verified destination.",
    });
    const app = await createApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/google-merchant/shipping-destinations",
        headers: { "x-test-permission": "merchant:manage" },
        payload: { countryCode: "CA" },
      });
      expect(response.statusCode).toBe(409);
      expect(mocks.saveDestination).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("audits verification and activation with previous and updated values", async () => {
    const enabled = {
      ...oldDestination,
      shippingService: "Checkout standard",
      shippingPriceMicros: "500000000",
      enabled: true,
      verifiedAt: new Date("2026-12-28T00:00:00.000Z"),
      verifiedByAdminId: "admin-test-id",
      verificationNote: "Business and currency checks completed.",
    };
    mocks.findUnique.mockResolvedValue(oldDestination);
    mocks.saveDestination.mockResolvedValue(enabled);
    const app = await createApp();
    try {
      const response = await app.inject({
        method: "PUT",
        url: "/google-merchant/shipping-destinations/CA",
        headers: { "x-test-permission": "merchant:manage" },
        payload: {
          shippingService: "Checkout standard",
          shippingPriceInr: "500.00",
          enabled: true,
          verified: true,
          verificationNote: "Business and currency checks completed.",
        },
      });
      expect(response.statusCode).toBe(200);
      const actions = mocks.audit.mock.calls.map((call) => call[1]);
      expect(actions).toContain("MERCHANT_COUNTRY_VERIFIED");
      expect(actions).toContain("MERCHANT_COUNTRY_ENABLED");
      expect(mocks.audit.mock.calls[0][3]).toContain('"previous"');
      expect(mocks.audit.mock.calls[0][3]).toContain('"updated"');
    } finally {
      await app.close();
    }
  });

  it("keeps removal visible as pending until reconciliation reports completion", async () => {
    const pendingRemoval = {
      ...oldDestination,
      removalRequestedAt: new Date("2026-12-28T00:00:00.000Z"),
      removalCompletedAt: null,
    };
    mocks.findUnique.mockResolvedValue(oldDestination);
    mocks.findUniqueOrThrow.mockResolvedValue(pendingRemoval);
    const app = await createApp();
    try {
      const response = await app.inject({
        method: "DELETE",
        url: "/google-merchant/shipping-destinations/CA",
        headers: { "x-test-permission": "merchant:manage" },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().data.removalPending).toBe(true);
      expect(mocks.audit).toHaveBeenCalledWith(
        expect.anything(),
        "MERCHANT_COUNTRY_REMOVAL_REQUESTED",
        "MerchantShippingDestination:CA",
        expect.stringContaining('"previous"'),
      );
    } finally {
      await app.close();
    }
  });
});
