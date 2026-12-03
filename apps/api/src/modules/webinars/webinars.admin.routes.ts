import { FastifyInstance } from 'fastify';
import { adminActor, protectAdminScope, requirePermission, sendOk } from '../products/shop-http';
import {
  AddSeriesSessionSchema,
  AdminListWebinarsQuerySchema,
  CreateWebinarSchema,
  CreateWebinarSeriesSchema,
  UpdateWebinarSchema,
  WebinarSeriesUuidParamSchema,
  WebinarUuidParamSchema,
} from './webinars.schemas';
import { webinarsService } from './webinars.service';

/**
 * Admin webinar management routes registered under /api/v1/admin.
 */
export async function webinarsAdminRoutes(fastify: FastifyInstance) {
  protectAdminScope(fastify);

  fastify.get('/webinars', { preHandler: [requirePermission('webinars:read')] }, async (request, reply) => {
    const query = AdminListWebinarsQuerySchema.parse(request.query);
    const result = await webinarsService.listAdminWebinars(query);
    return sendOk(reply, result, 'Admin webinars fetched successfully');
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

  fastify.post('/webinars/:id/cancel', { preHandler: [requirePermission('webinars:update')] }, async (request, reply) => {
    const { id } = WebinarUuidParamSchema.parse(request.params);
    const actor = await adminActor(request);
    const webinar = await webinarsService.cancelWebinar(id, actor);
    return sendOk(reply, { webinar }, 'Webinar cancelled successfully');
  });

  fastify.post('/webinar-series', { preHandler: [requirePermission('webinars:create')] }, async (request, reply) => {
    const body = CreateWebinarSeriesSchema.parse(request.body);
    const actor = await adminActor(request);
    const series = await webinarsService.createSeries(body, actor);
    return sendOk(reply, { series }, 'Webinar series created successfully', 201);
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
}
