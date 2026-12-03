import { FastifyInstance } from 'fastify';
import { sendOk } from '../products/shop-http';
import {
  GetWebinarRecordingQuerySchema,
  ListWebinarSeriesQuerySchema,
  ListWebinarsQuerySchema,
  PurchaseWebinarBodySchema,
  WebinarIdOrSlugParamSchema,
  WebinarSeriesIdOrSlugParamSchema,
} from './webinars.schemas';
import { webinarsService } from './webinars.service';
import { webinarPurchaseService } from './webinar-purchase.service';
import { webinarEntitlementService } from './webinar-entitlement.service';

export async function webinarsRoutes(fastify: FastifyInstance) {
  /**
   * GET /api/v1/webinars
   * Public webinar discovery with filtering, pagination, and sorting.
   * Never exposes zoomMeetingUrl.
   */
  fastify.get('/', async (request, reply) => {
    const query = ListWebinarsQuerySchema.parse(request.query);
    const result = await webinarsService.listPublicWebinars(query);
    return sendOk(reply, result, 'Webinars fetched successfully');
  });

  /**
   * GET /api/v1/webinars/:id
   * Public webinar detail by UUID or slug.
   * Never exposes zoomMeetingUrl.
   */
  fastify.get('/:id', async (request, reply) => {
    const { id } = WebinarIdOrSlugParamSchema.parse(request.params);
    const webinar = await webinarsService.getPublicWebinar(id);
    return sendOk(reply, { webinar }, 'Webinar fetched successfully');
  });

  /**
   * GET /api/v1/webinars/:id/join
   * Protected join endpoint: verifies entitlement/free access and returns Zoom meeting URL.
   */
  fastify.get(
    '/:id/join',
    {
      onRequest: [fastify.authenticate],
    },
    async (request, reply) => {
      const { id } = WebinarIdOrSlugParamSchema.parse(request.params);
      const joinData = await webinarEntitlementService.getJoinLink(request.user.id, id);
      return sendOk(reply, joinData, 'Webinar join link retrieved successfully');
    }
  );

  /**
   * GET /api/v1/webinars/:id/recording
   * Protected recording access endpoint: verifies entitlement/free access and issues
   * short-lived signed URLs for private storage recordings.
   */
  fastify.get(
    '/:id/recording',
    {
      onRequest: [fastify.authenticate],
    },
    async (request, reply) => {
      const { id } = WebinarIdOrSlugParamSchema.parse(request.params);
      const { recordingId } = GetWebinarRecordingQuerySchema.parse(request.query);
      const recordingData = await webinarEntitlementService.getRecordingAccess(
        request.user.id,
        id,
        recordingId
      );
      return sendOk(reply, recordingData, 'Webinar recording access granted');
    }
  );

  /**
   * POST /api/v1/webinars/:id/purchase
   * Initiate a paid webinar purchase via Razorpay using server-authoritative pricing.
   */
  fastify.post(
    '/:id/purchase',
    {
      onRequest: [fastify.authenticate],
    },
    async (request, reply) => {
      const { id } = WebinarIdOrSlugParamSchema.parse(request.params);
      const body = PurchaseWebinarBodySchema.parse(request.body ?? {});
      const result = await webinarPurchaseService.initiatePurchase(request.user.id, id, body);
      return sendOk(reply, result, 'Webinar purchase order created successfully', 201);
    }
  );
}

export async function webinarSeriesRoutes(fastify: FastifyInstance) {
  /**
   * GET /api/v1/webinar-series
   * Public webinar series discovery.
   */
  fastify.get('/', async (request, reply) => {
    const query = ListWebinarSeriesQuerySchema.parse(request.query);
    const result = await webinarsService.listPublicSeries(query);
    return sendOk(reply, result, 'Webinar series fetched successfully');
  });

  /**
   * GET /api/v1/webinar-series/:id
   * Public webinar series detail with ordered published sessions.
   */
  fastify.get('/:id', async (request, reply) => {
    const { id } = WebinarSeriesIdOrSlugParamSchema.parse(request.params);
    const series = await webinarsService.getPublicSeries(id);
    return sendOk(reply, { series }, 'Webinar series fetched successfully');
  });
}
