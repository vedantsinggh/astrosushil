import { FastifyInstance } from "fastify";
import { z } from "zod/v3";
import { checkPermission } from "../admin/rbac/check-permission";
import { merchantService } from "./merchant.service";
import { config } from "../../config";
import { prisma } from "../../services/prisma.service";
import { adminActor, audit } from "../products/shop-http";
import {
  isIso3166Alpha2CountryCode,
  microsToInrShippingPrice,
} from "./merchant.service";

function destinationSnapshot(destination: {
  countryCode: string;
  shippingService: string | null;
  shippingPriceMicros: bigint | string | null;
  enabled: boolean;
  verifiedAt: Date | null;
  verifiedByAdminId?: string | null;
  verificationNote?: string | null;
  removalRequestedAt?: Date | null;
  removalCompletedAt?: Date | null;
}) {
  const shippingPriceMicros =
    typeof destination.shippingPriceMicros === "string"
      ? BigInt(destination.shippingPriceMicros)
      : destination.shippingPriceMicros;
  return {
    countryCode: destination.countryCode,
    shippingService: destination.shippingService,
    shippingPriceInr: microsToInrShippingPrice(shippingPriceMicros),
    enabled: destination.enabled,
    verifiedAt: destination.verifiedAt?.toISOString() ?? null,
    verifiedByAdminId: destination.verifiedByAdminId ?? null,
    verificationNote: destination.verificationNote ?? null,
    removalRequestedAt: destination.removalRequestedAt?.toISOString() ?? null,
    removalCompletedAt: destination.removalCompletedAt?.toISOString() ?? null,
  };
}

async function auditDestinationChange(
  request: Parameters<typeof adminActor>[0],
  action: string,
  countryCode: string,
  previous: ReturnType<typeof destinationSnapshot> | null,
  updated: ReturnType<typeof destinationSnapshot>,
) {
  await audit(
    await adminActor(request),
    action,
    `MerchantShippingDestination:${countryCode}`,
    JSON.stringify({
      countryCode,
      timestamp: new Date().toISOString(),
      previous,
      updated,
    }),
  );
}

function destinationActions(
  previous: ReturnType<typeof destinationSnapshot>,
  updated: ReturnType<typeof destinationSnapshot>,
) {
  const actions: string[] = [];
  if (previous.verifiedAt !== updated.verifiedAt) {
    actions.push(
      updated.verifiedAt
        ? "MERCHANT_COUNTRY_VERIFIED"
        : "MERCHANT_COUNTRY_UNVERIFIED",
    );
  }
  if (previous.enabled !== updated.enabled) {
    actions.push(
      updated.enabled
        ? "MERCHANT_COUNTRY_ENABLED"
        : "MERCHANT_COUNTRY_DISABLED",
    );
  }
  if (
    previous.shippingService !== updated.shippingService ||
    previous.shippingPriceInr !== updated.shippingPriceInr ||
    previous.verificationNote !== updated.verificationNote
  ) {
    actions.push("MERCHANT_COUNTRY_SHIPPING_CONFIGURATION_CHANGED");
  }
  return actions.length ? actions : ["MERCHANT_COUNTRY_CONFIGURATION_UPDATED"];
}

export async function merchantRoutes(fastify: FastifyInstance) {
  fastify.addHook("onRequest", fastify.authenticate);
  fastify.addHook(
    "onRequest",
    fastify.authorize(["SUPER_ADMIN", "ADMIN", "SUPPORT"]),
  );
  fastify.get(
    "/google-merchant",
    { preHandler: [checkPermission("merchant:read")] },
    async () => ({ success: true, data: await merchantService.overview() }),
  );
  fastify.get(
    "/google-merchant/products",
    { preHandler: [checkPermission("merchant:read")] },
    async () => ({ success: true, data: await merchantService.listProducts() }),
  );
  fastify.get(
    "/google-merchant/shipping-destinations",
    { preHandler: [checkPermission("merchant:read")] },
    async () => ({
      success: true,
      data: await merchantService.listShippingDestinations(),
    }),
  );
  fastify.post(
    "/google-merchant/shipping-destinations",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const body = z
        .object({
          countryCode: z
            .string()
            .trim()
            .toUpperCase()
            .refine(
              isIso3166Alpha2CountryCode,
              "Use a real ISO alpha-2 country code",
            ),
        })
        .safeParse(request.body);
      if (!body.success || body.data?.countryCode === "IN")
        return reply.code(400).send({
          success: false,
          message: "Enter a two-letter destination code other than IN",
        });
      try {
        const previous = await prisma.merchantShippingDestination.findUnique({
          where: { countryCode: body.data.countryCode },
        });
        if (previous && !previous.removalCompletedAt) {
          return reply.code(409).send({
            success: false,
            message: "That destination is already configured",
          });
        }
        const destination = await merchantService.saveShippingDestination({
          countryCode: body.data.countryCode,
          shippingService: null,
          shippingPriceInr: null,
          enabled: false,
          verified: false,
          verifiedByAdminId: null,
          verificationNote: null,
        });
        await auditDestinationChange(
          request,
          previous
            ? "MERCHANT_COUNTRY_REACTIVATED"
            : "MERCHANT_COUNTRY_CREATED",
          destination.countryCode,
          previous ? destinationSnapshot(previous) : null,
          destinationSnapshot(destination),
        );
        return reply.code(201).send({
          success: true,
          data: destination,
        });
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "P2002"
        )
          return reply.code(409).send({
            success: false,
            message: "That destination is already configured",
          });
        throw error;
      }
    },
  );
  fastify.put(
    "/google-merchant/shipping-destinations/:countryCode",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const params = z
        .object({
          countryCode: z
            .string()
            .trim()
            .toUpperCase()
            .refine(
              isIso3166Alpha2CountryCode,
              "Use a real ISO alpha-2 country code",
            ),
        })
        .safeParse(request.params);
      const body = z
        .object({
          shippingService: z.string().trim().max(100).nullable(),
          shippingPriceInr: z
            .string()
            .trim()
            .regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/)
            .nullable(),
          enabled: z.boolean(),
          verified: z.boolean(),
          verificationNote: z.string().trim().max(500).nullable(),
        })
        .safeParse(request.body);
      if (!params.success || params.data?.countryCode === "IN" || !body.success)
        return reply.code(400).send({
          success: false,
          message: "Destination settings are invalid",
        });
      try {
        const previousRow = await prisma.merchantShippingDestination.findUnique(
          {
            where: { countryCode: params.data.countryCode },
          },
        );
        if (!previousRow)
          return reply
            .code(404)
            .send({ success: false, message: "Destination not found" });
        const previous = destinationSnapshot(previousRow);
        const destination = await merchantService.saveShippingDestination({
          countryCode: params.data.countryCode,
          ...body.data,
          verifiedByAdminId: body.data.verified ? request.user.id : null,
        });
        const updated = destinationSnapshot(destination);
        for (const action of destinationActions(previous, updated)) {
          await auditDestinationChange(
            request,
            action,
            destination.countryCode,
            previous,
            updated,
          );
        }
        return { success: true, data: destination };
      } catch (error) {
        return reply.code(400).send({
          success: false,
          message:
            error instanceof Error
              ? error.message
              : "Destination settings are invalid",
        });
      }
    },
  );
  fastify.delete(
    "/google-merchant/shipping-destinations/:countryCode",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const params = z
        .object({
          countryCode: z
            .string()
            .trim()
            .toUpperCase()
            .refine(
              isIso3166Alpha2CountryCode,
              "Use a real ISO alpha-2 country code",
            ),
        })
        .safeParse(request.params);
      if (!params.success || params.data.countryCode === "IN")
        return reply
          .code(400)
          .send({ success: false, message: "Destination code is invalid" });
      const previousRow = await prisma.merchantShippingDestination.findUnique({
        where: { countryCode: params.data.countryCode },
      });
      if (!previousRow)
        return reply
          .code(404)
          .send({ success: false, message: "Destination not found" });
      const previous = destinationSnapshot(previousRow);
      const removed = await merchantService.removeShippingDestination(
        params.data.countryCode,
      );
      const updatedRow =
        await prisma.merchantShippingDestination.findUniqueOrThrow({
          where: { countryCode: params.data.countryCode },
        });
      const updated = destinationSnapshot(updatedRow);
      if (
        removed &&
        previous.removalRequestedAt !== updated.removalRequestedAt
      ) {
        await auditDestinationChange(
          request,
          "MERCHANT_COUNTRY_REMOVAL_REQUESTED",
          params.data.countryCode,
          previous,
          updated,
        );
      }
      return {
        success: true,
        data: {
          removalPending: Boolean(
            updated.removalRequestedAt && !updated.removalCompletedAt,
          ),
          destination: updated,
        },
      };
    },
  );
  fastify.post(
    "/google-merchant/products/:id/dry-run",
    { preHandler: [checkPermission("merchant:read")] },
    async (request, reply) => {
      try {
        return {
          success: true,
          data: await merchantService.dryRun(
            (request.params as { id: string }).id,
          ),
        };
      } catch (error) {
        if (error instanceof Error && error.message === "Product not found")
          return reply
            .code(404)
            .send({ success: false, message: error.message });
        return reply.code(400).send({
          success: false,
          message: error instanceof Error ? error.message : "Dry run failed",
        });
      }
    },
  );
  fastify.post(
    "/google-merchant/products/:id/sync",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const id = (request.params as { id: string }).id;
      const product = await prisma.product.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!product)
        return reply
          .code(404)
          .send({ success: false, message: "Product not found" });
      return {
        success: true,
        data: { queued: await merchantService.enqueue(id) },
      };
    },
  );
  fastify.post(
    "/google-merchant/sync",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const body = z
        .object({ confirm: z.literal(true) })
        .safeParse(request.body);
      if (!body.success)
        return reply.code(400).send({
          success: false,
          message: "Explicit confirmation is required for bulk synchronization",
        });
      const queued = await merchantService.enqueue();
      return { success: true, data: { queued } };
    },
  );
  fastify.post(
    "/google-merchant/retry-failed",
    { preHandler: [checkPermission("merchant:manage")] },
    async () => {
      const result = await prisma.merchantSyncJob.updateMany({
        where: { status: "FAILED" },
        data: { status: "PENDING", availableAt: new Date(), lastError: null },
      });
      return { success: true, data: { queued: result.count } };
    },
  );
  fastify.put(
    "/google-merchant/pause",
    { preHandler: [checkPermission("merchant:manage")] },
    async (request, reply) => {
      const body = z.object({ paused: z.boolean() }).safeParse(request.body);
      if (!body.success)
        return reply
          .code(400)
          .send({ success: false, message: "paused must be a boolean" });
      return {
        success: true,
        data: await merchantService.setPaused(body.data.paused),
      };
    },
  );
  fastify.post(
    "/google-merchant/refresh-status",
    { preHandler: [checkPermission("merchant:manage")] },
    async (_request, reply) => {
      if (
        !config.GOOGLE_MERCHANT_ENABLED ||
        config.GOOGLE_MERCHANT_DRY_RUN ||
        !config.GOOGLE_MERCHANT_DATA_SOURCE_ID
      ) {
        return reply.code(409).send({
          success: false,
          message:
            "Google status refresh requires enabled live Merchant configuration",
        });
      }
      try {
        return {
          success: true,
          data: { refreshed: await merchantService.refreshStatuses() },
        };
      } catch {
        return reply.code(502).send({
          success: false,
          message:
            "Google product status refresh failed; credentials and Merchant API access may need review.",
        });
      }
    },
  );
}
