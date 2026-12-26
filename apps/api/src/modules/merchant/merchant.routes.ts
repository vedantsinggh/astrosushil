import { FastifyInstance } from 'fastify';
import { z } from 'zod/v3';
import { checkPermission } from '../admin/rbac/check-permission';
import { merchantService } from './merchant.service';
import { config } from '../../config';
import { prisma } from '../../services/prisma.service';

export async function merchantRoutes(fastify: FastifyInstance) {
  fastify.addHook('onRequest', fastify.authenticate);
  fastify.addHook('onRequest', fastify.authorize(['SUPER_ADMIN', 'ADMIN', 'SUPPORT']));
  fastify.get('/google-merchant', { preHandler: [checkPermission('merchant:read')] }, async () => ({ success: true, data: await merchantService.overview() }));
  fastify.get('/google-merchant/products', { preHandler: [checkPermission('merchant:read')] }, async () => ({ success: true, data: await merchantService.listProducts() }));
  fastify.post('/google-merchant/products/:id/dry-run', { preHandler: [checkPermission('merchant:read')] }, async (request, reply) => {
    try { return { success: true, data: await merchantService.dryRun((request.params as { id: string }).id) }; }
    catch (error) {
      if (error instanceof Error && error.message === 'Product not found') return reply.code(404).send({ success: false, message: error.message });
      return reply.code(400).send({ success: false, message: error instanceof Error ? error.message : 'Dry run failed' });
    }
  });
  fastify.post('/google-merchant/products/:id/sync', { preHandler: [checkPermission('merchant:manage')] }, async (request, reply) => {
    const id = (request.params as { id: string }).id;
    const product = await prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!product) return reply.code(404).send({ success: false, message: 'Product not found' });
    return { success: true, data: { queued: await merchantService.enqueue(id) } };
  });
  fastify.post('/google-merchant/sync', { preHandler: [checkPermission('merchant:manage')] }, async (request, reply) => {
    const body = z.object({ confirm: z.literal(true) }).safeParse(request.body);
    if (!body.success) return reply.code(400).send({ success: false, message: 'Explicit confirmation is required for bulk synchronization' });
    const queued = await merchantService.enqueue();
    return { success: true, data: { queued } };
  });
  fastify.post('/google-merchant/retry-failed', { preHandler: [checkPermission('merchant:manage')] }, async () => {
    const result = await prisma.merchantSyncJob.updateMany({ where: { status: 'FAILED' }, data: { status: 'PENDING', availableAt: new Date(), lastError: null } });
    return { success: true, data: { queued: result.count } };
  });
  fastify.put('/google-merchant/pause', { preHandler: [checkPermission('merchant:manage')] }, async (request, reply) => {
    const body = z.object({ paused: z.boolean() }).safeParse(request.body);
    if (!body.success) return reply.code(400).send({ success: false, message: 'paused must be a boolean' });
    return { success: true, data: await merchantService.setPaused(body.data.paused) };
  });
  fastify.post('/google-merchant/refresh-status', { preHandler: [checkPermission('merchant:manage')] }, async (_request, reply) => {
    if (!config.GOOGLE_MERCHANT_ENABLED || config.GOOGLE_MERCHANT_DRY_RUN || !config.GOOGLE_MERCHANT_DATA_SOURCE_ID) {
      return reply.code(409).send({ success: false, message: 'Google status refresh requires enabled live Merchant configuration' });
    }
    try { return { success: true, data: { refreshed: await merchantService.refreshStatuses() } }; }
    catch { return reply.code(502).send({ success: false, message: 'Google product status refresh failed; credentials and Merchant API access may need review.' }); }
  });
}
