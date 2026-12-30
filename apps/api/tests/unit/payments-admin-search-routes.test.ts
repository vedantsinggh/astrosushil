import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  search: vi.fn(),
  checkOrderStatus: vi.fn(),
  syncOrder: vi.fn(),
  auditCreate: vi.fn(),
  auditUpdate: vi.fn(),
}));

vi.mock("../../src/services/prisma.service", () => ({
  prisma: { auditLog: { create: mocks.auditCreate, update: mocks.auditUpdate } },
}));
vi.mock("../../src/modules/admin/admin.service", () => ({ adminService: { logAction: vi.fn() } }));
vi.mock("../../src/modules/admin/rbac/check-permission", () => ({
  checkPermission: (permission: string) => async (request: FastifyRequest, reply: { code: (status: number) => { send: (body: unknown) => void } }) => {
    const current = request as FastifyRequest & { user: { permissions?: string[] } };
    if (!current.user.permissions?.includes(permission)) {
      return reply.code(403).send({ error: "permission denied" });
    }
  },
}));
vi.mock("../../src/modules/payments/payment-admin-search.service", () => ({
  PAYMENT_SEARCH_STATUSES: ["ALL", "PENDING", "PAID", "FAILED", "AUTHORIZED", "CAPTURED", "REFUNDED", "PARTIALLY_REFUNDED", "CANCELLED"],
  paymentAdminSearchService: { search: mocks.search },
}));
vi.mock("../../src/modules/payments/payment-health.service", () => ({
  paymentHealthService: { getHealth: vi.fn(async () => ({ worker: { healthy: true } })) },
}));
vi.mock("../../src/modules/payments/payment-reconciliation.service", () => ({
  paymentReconciliationService: {
    checkOrderStatus: mocks.checkOrderStatus,
    syncOrder: mocks.syncOrder,
  },
}));
vi.mock("../../src/modules/payments/payments.service", () => ({ paymentsService: { refundAsStaff: vi.fn() } }));

import { globalErrorHandler } from "../../src/errors/error-handler";
import { paymentsAdminRoutes } from "../../src/modules/payments/payments.admin.routes";

let app: FastifyInstance;

beforeAll(async () => {
  app = Fastify();
  app.setErrorHandler(globalErrorHandler);
  app.decorate("authenticate", async (request: FastifyRequest) => {
    (request as FastifyRequest & { user: unknown }).user = {
      id: "staff-1",
      role: "SUPPORT",
      email: "staff@example.test",
      permissions: [...mocks.permissions],
    };
  });
  app.decorate("authorize", () => async () => undefined);
  await app.register(paymentsAdminRoutes, { prefix: "/api/v1" });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  mocks.permissions.clear();
  mocks.search.mockReset();
  mocks.checkOrderStatus.mockReset();
  mocks.syncOrder.mockReset();
  mocks.auditCreate.mockReset().mockResolvedValue({ id: "audit-1" });
  mocks.auditUpdate.mockReset().mockResolvedValue({ id: "audit-1" });
});

describe("Admin payment search and verification routes", () => {
  it("requires payments:read and passes validated server-side filters", async () => {
    const denied = await app.inject({ method: "GET", url: "/api/v1/admin/payments/search" });
    expect(denied.statusCode).toBe(403);

    mocks.permissions.add("payments:read");
    mocks.search.mockResolvedValue({ items: [], pagination: { page: 2, pageSize: 10, total: 0, totalPages: 0 } });
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/payments/search?query=asha%40example.test&status=FAILED&from=2026-12-01&to=2026-12-30&page=2&pageSize=10",
    });

    expect(response.statusCode).toBe(200);
    expect(mocks.search).toHaveBeenCalledWith({
      query: "asha@example.test",
      status: "FAILED",
      from: "2026-12-01",
      to: "2026-12-30",
      page: 2,
      pageSize: 10,
    });
  });

  it("rejects invalid date ranges and bounds the page size", async () => {
    mocks.permissions.add("payments:read");
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/payments/search?from=2026-12-31&to=2026-12-01&pageSize=1000",
    });

    expect(response.statusCode).toBe(400);
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("keeps status check read-only and permission-protects Verify & Sync", async () => {
    mocks.permissions.add("payments:read");
    const orderId = "11111111-1111-4111-8111-111111111111";
    mocks.checkOrderStatus.mockResolvedValue({ status: "CAPTURED", orderId, paymentId: "pay-1" });
    const checked = await app.inject({
      method: "GET",
      url: `/api/v1/admin/payments/orders/${orderId}/check-status`,
    });

    expect(checked.statusCode).toBe(200);
    expect(checked.json().status).toBe("CAPTURED");
    expect(mocks.checkOrderStatus).toHaveBeenCalledWith(orderId);
    expect(mocks.syncOrder).not.toHaveBeenCalled();

    const deniedSync = await app.inject({
      method: "POST",
      url: `/api/v1/admin/payments/orders/${orderId}/verify-sync`,
      payload: {},
    });
    expect(deniedSync.statusCode).toBe(403);
    expect(mocks.syncOrder).not.toHaveBeenCalled();
  });
});
