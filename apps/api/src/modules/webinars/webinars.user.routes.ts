import { FastifyInstance } from 'fastify';
import { sendOk } from '../products/shop-http';
import { ListMyWebinarsQuerySchema, WebinarIdOrSlugParamSchema } from './webinars.schemas';
import { webinarsService } from './webinars.service';

/**
 * Authenticated user webinar routes registered under /api/v1/users/me/webinars.
 */
export async function webinarsUserRoutes(fastify: FastifyInstance) {
  fastify.addHook('onRequest', fastify.authenticate);

  fastify.get('/', async (request, reply) => {
    const query = ListMyWebinarsQuerySchema.parse(request.query);
    const result = await webinarsService.listUserWebinars(request.user.id, query);
    return sendOk(reply, result, 'User webinars fetched successfully');
  });

  fastify.get('/:id', async (request, reply) => {
    const { id } = WebinarIdOrSlugParamSchema.parse(request.params);
    const webinar = await webinarsService.getUserWebinarDetail(id, request.user.id);
    return sendOk(reply, { webinar }, 'User webinar fetched successfully');
  });
}
