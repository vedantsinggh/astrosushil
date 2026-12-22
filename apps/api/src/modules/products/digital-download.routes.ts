import { FastifyInstance } from 'fastify';
import { prisma } from '../../services/prisma.service';
import { productsService } from './products.service';
import { verifyDigitalDownloadToken } from './digital-download-link';

export async function digitalDownloadRoutes(fastify: FastifyInstance) {
  fastify.get<{
    Params: { orderId: string };
    Querystring: { token?: string; file?: string };
  }>('/:orderId', {
    config: {
      rateLimit: { max: 30, timeWindow: '1 minute' },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Robots-Tag', 'noindex, nofollow');

    const { orderId } = request.params;
    const { token } = request.query;

    if (
      !/^[a-f0-9-]{36}$/i.test(orderId) ||
      typeof token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(token)
    ) {
      return reply.code(403).send({ message: 'Invalid download link' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        userId: true,
        status: true,
        paymentStatus: true,
      },
    });

    if (
      !order ||
      !verifyDigitalDownloadToken(orderId, order.userId, token) ||
      !['PAID', 'FULFILLED', 'PARTIALLY_REFUNDED'].includes(order.status) ||
      !['CAPTURED', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
    ) {
      return reply.code(403).send({ message: 'Download access unavailable' });
    }

    const entitlements = await prisma.digitalProductEntitlement.findMany({
      orderBy: { id: 'asc' },
      where: {
        orderId,
        userId: order.userId,
        status: 'ACTIVE',
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: new Date() } },
        ],
      },
    });

    if (!entitlements.length) {
      return reply.code(404).send({ message: 'Digital product unavailable' });
    }

    const files = entitlements.flatMap(entitlement => {
      const bundle = Array.isArray(entitlement.bundleAssets)
        ? entitlement.bundleAssets
        : [];

      if (bundle.length > 0) {
        return bundle.map((asset, index) => ({
          entitlementId: entitlement.id,
          assetIndex: index as number | undefined,
          name: String((asset as any)?.name || entitlement.assetName || 'Digital product'),
        }));
      }

      return [{
        entitlementId: entitlement.id,
        assetIndex: undefined as number | undefined,
        name: entitlement.assetName || 'Digital product',
      }];
    });

    const file = request.query.file;

    if (files.length > 1 && file === undefined) {
      const escapeHtml = (value: string) => value.replace(
        /[&<>"']/g,
        char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
          '"': '&quot;', "'": '&#39;' }[char] || char)
      );

      const links = files.map((item) =>
        `<p><a href="?token=${token}&amp;file=${encodeURIComponent(item.entitlementId + ':' + (item.assetIndex ?? 'single'))}">${escapeHtml(item.name)}</a></p>`
      ).join('');

      return reply.type('text/html; charset=utf-8').send(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Digital Downloads</title></head><body><h2>Your Digital Products</h2>${links}</body></html>`
      );
    }

    if (file !== undefined &&
        (typeof file !== 'string' || !/^[a-zA-Z0-9-]+:(single|\d+)$/.test(file))) {
      return reply.code(400).send({ message: 'Invalid file' });
    }

    const selected = file === undefined
      ? files[0]
      : files.find(item =>
          item.entitlementId + ':' + (item.assetIndex ?? 'single') === file
        );

    if (!selected) {
      return reply.code(404).send({ message: 'File unavailable' });
    }

    const download = await productsService.getSecureDownloadUrl(
      order.userId,
      selected.entitlementId,
      selected.assetIndex
    );

    return reply.code(302)
      .header('Location', download.downloadUrl)
      .send();
  });
}
