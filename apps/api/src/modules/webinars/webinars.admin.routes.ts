import { FastifyInstance } from 'fastify';
import { adminActor, protectAdminScope, requirePermission, sendOk } from '../products/shop-http';
import {
  AddSeriesSessionSchema,
  AdminListPurchasesQuerySchema,
  AdminListRecordingsQuerySchema,
  AdminListWebinarsQuerySchema,
  CreateWebinarRecordingSchema,
  CreateWebinarSchema,
  CreateWebinarSeriesSchema,
  ListWebinarSeriesQuerySchema,
  RecordingUuidParamSchema,
  ReorderSeriesSessionsSchema,
  SeriesSessionParamsSchema,
  UpdateWebinarRecordingSchema,
  UpdateWebinarSchema,
  UpdateWebinarSeriesSchema,
  WebinarSeriesUuidParamSchema,
  WebinarUuidParamSchema,
} from './webinars.schemas';
import { webinarsService } from './webinars.service';
import { webinarsAdminOpsService } from './webinars.admin-ops.service';

/**
 * Admin webinar management routes registered under /api/v1/admin.
 */
export async function webinarsAdminRoutes(fastify: FastifyInstance) {
  protectAdminScope(fastify);

  // Static /webinars/* routes registered before /webinars/:id
  fastify.get('/webinars/stats', { preHandler: [requirePermission('webinars:read')] }, async (_request, reply) => {
    const stats = await webinarsAdminOpsService.getDashboardStats();
    return sendOk(reply, stats, 'Webinar stats fetched successfully');
  });

  fastify.get('/webinars/analytics', { preHandler: [requirePermission('webinars:read')] }, async (_request, reply) => {
    const analytics = await webinarsAdminOpsService.getAnalytics();
    return sendOk(reply, analytics, 'Webinar analytics fetched successfully');
  });

  fastify.get('/webinars/purchases', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const query = AdminListPurchasesQuerySchema.parse(request.query);
    const result = await webinarsAdminOpsService.listPurchases(query);
    return sendOk(reply, result, 'Webinar purchases fetched successfully');
  });

  fastify.get('/webinars/recordings', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const query = AdminListRecordingsQuerySchema.parse(request.query);
    const result = await webinarsAdminOpsService.listRecordings(query);
    return sendOk(reply, result, 'Webinar recordings fetched successfully');
  });

  fastify.patch(
    '/webinars/recordings/:recordingId',
    { preHandler: [requirePermission('webinars:update')] },
    async (request, reply) => {
      const { recordingId } = RecordingUuidParamSchema.parse(request.params);
      const body = UpdateWebinarRecordingSchema.parse(request.body);
      const actor = await adminActor(request);
      const recording = await webinarsAdminOpsService.updateRecording(recordingId, body, actor);
      return sendOk(reply, { recording }, 'Webinar recording updated successfully');
    }
  );

  fastify.delete(
    '/webinars/recordings/:recordingId',
    { preHandler: [requirePermission('webinars:delete')] },
    async (request, reply) => {
      const { recordingId } = RecordingUuidParamSchema.parse(request.params);
      const actor = await adminActor(request);
      const result = await webinarsAdminOpsService.deleteRecording(recordingId, actor);
      return sendOk(reply, result, 'Webinar recording deleted successfully');
    }
  );

  fastify.get('/webinars', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const query = AdminListWebinarsQuerySchema.parse(request.query);
    const result = await webinarsService.listAdminWebinars(query);
    return sendOk(reply, result, 'Admin webinars fetched successfully');
  });

  fastify.get('/webinars/:id', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const webinar = await webinarsAdminOpsService.getAdminWebinar(id);
    return sendOk(reply, { webinar }, 'Admin webinar fetched successfully');
  });

  fastify.post('/webinars', { preHandler: [requirePermission('webinars:create')] }, async (request, reply) => {
    const body = CreateWebinarSchema.parse(request.body);
    const actor = await adminActor(request);
    const webinar = await webinarsService.createWebinar(body, actor);
    return sendOk(reply, { webinar }, 'Webinar created successfully', 201);
  });

  fastify.patch('/webinars/:id', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const body = UpdateWebinarSchema.parse(request.body);
    const actor = await adminActor(request);
    const webinar = await webinarsService.updateWebinar(id, body, actor);
    return sendOk(reply, { webinar }, 'Webinar updated successfully');
  });

  fastify.delete('/webinars/:id', { preHandler: [requirePermission('webinars:delete')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const result = await webinarsService.deleteWebinar(id, actor);
    const message = result.archived
      ? 'Webinar archived (it has entitlement records)'
      : 'Webinar deleted successfully';
    return sendOk(reply, result, message);
  });

  fastify.post('/webinars/:id/publish', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const webinar = await webinarsService.publishWebinar(id, actor);
    return sendOk(reply, { webinar }, 'Webinar published successfully');
  });

  fastify.post('/webinars/:id/unpublish', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const webinar = await webinarsAdminOpsService.unpublishWebinar(id, actor);
    return sendOk(reply, { webinar }, 'Webinar unpublished successfully');
  });

  fastify.post('/webinars/:id/cancel', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const webinar = await webinarsService.cancelWebinar(id, actor);
    return sendOk(reply, { webinar }, 'Webinar cancelled successfully');
  });

  fastify.post(
    '/webinars/:id/recordings',
    { preHandler: [requirePermission('webinars:create')] },
    async (request, reply) => {
      const { id } = WebinarUuidParamSchema.parse(request.params);
      const body = CreateWebinarRecordingSchema.parse(request.body);
      const actor = await adminActor(request);
      const recording = await webinarsAdminOpsService.createRecording(id, body, actor);
      return sendOk(reply, { recording }, 'Webinar recording added successfully', 201);
    }
  );

  // Series management
  fastify.get('/webinar-series', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const query = ListWebinarSeriesQuerySchema.parse(request.query);
    const result = await webinarsAdminOpsService.listAdminSeries(query);
    return sendOk(reply, result, 'Admin webinar series fetched successfully');
  });

  fastify.post('/webinar-series', { preHandler: [requirePermission('webinars:create')] }, async (request, reply) => {
    const body = CreateWebinarSeriesSchema.parse(request.body);
    const actor = await adminActor(request);
    const series = await webinarsService.createSeries(body, actor);
    return sendOk(reply, { series }, 'Webinar series created successfully', 201);
  });

  fastify.patch('/webinar-series/:id', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
    const body = UpdateWebinarSeriesSchema.parse(request.body);
    const actor = await adminActor(request);
    const series = await webinarsAdminOpsService.updateSeries(id, body, actor);
    return sendOk(reply, { series }, 'Webinar series updated successfully');
  });

  fastify.delete('/webinar-series/:id', { preHandler: [requirePermission('webinars:delete')] }, async (request, reply) => {
    const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const result = await webinarsAdminOpsService.deleteSeries(id, actor);
    return sendOk(reply, result, 'Webinar series deleted successfully');
  });

  fastify.post('/webinar-series/:id/publish', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const series = await webinarsAdminOpsService.publishSeries(id, actor);
    return sendOk(reply, { series }, 'Webinar series published successfully');
  });

  fastify.post('/webinar-series/:id/unpublish', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const series = await webinarsAdminOpsService.unpublishSeries(id, actor);
    return sendOk(reply, { series }, 'Webinar series unpublished successfully');
  });

  fastify.post(
    '/webinar-series/:id/sessions',
    { preHandler: [requirePermission('webinars:update')] },
    async (request, reply) => {
      const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
      const body = AddSeriesSessionSchema.parse(request.body);
      const actor = await adminActor(request);
      const session = await webinarsService.addSeriesSession(id, body, actor);
      return sendOk(reply, { session }, 'Webinar added to series successfully', 201);
    }
  );

  fastify.delete(
    '/webinar-series/:id/sessions/:sessionId',
    { preHandler: [requirePermission('webinars:update')] },
    async (request, reply) => {
      const { id, sessionId } = SeriesSessionParamsSchema.parse(request.params);
      const actor = await adminActor(request);
      const result = await webinarsAdminOpsService.removeSeriesSession(id, sessionId, actor);
      return sendOk(reply, result, 'Session removed from series successfully');
    }
  );

  fastify.put(
    '/webinar-series/:id/sessions/reorder',
    { preHandler: [requirePermission('webinars:update')] },
    async (request, reply) => {
      const { id } = WebinarSeriesUuidParamSchema.parse(request.params);
      const { sessionIds } = ReorderSeriesSessionsSchema.parse(request.body);
      const actor = await adminActor(request);
      const result = await webinarsAdminOpsService.reorderSeriesSessions(id, sessionIds, actor);
      return sendOk(reply, result, 'Series sessions reordered successfully');
    }
  );
}
