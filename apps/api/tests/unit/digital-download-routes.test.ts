import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  order: vi.fn(),
  entitlements: vi.fn(),
  download: vi.fn(),
}));

vi.mock('../../src/services/prisma.service', () => ({
  prisma: {
    order: { findUnique: mocks.order },
    digitalProductEntitlement: { findMany: mocks.entitlements },
  },
}));

vi.mock('../../src/modules/products/products.service', () => ({
  productsService: { getSecureDownloadUrl: mocks.download },
}));

import { digitalDownloadRoutes } from '../../src/modules/products/digital-download.routes';
import { createDigitalDownloadLink } from '../../src/modules/products/digital-download-link';

const orderId = '11111111-1111-4111-8111-111111111111';
const userId = 'test-user';

const paidOrder = {
  userId,
  status: 'PAID',
  paymentStatus: 'CAPTURED',
};

const asset = {
  id: 'entitlement-1',
  assetName: 'Maa Lakshmi',
  bundleAssets: null,
};

function path() {
  const url = new URL(createDigitalDownloadLink(orderId, userId));
  return url.pathname + url.search;
}

async function request(url: string) {
  const app = Fastify();

  try {
    await app.register(digitalDownloadRoutes, {
      prefix: '/api/v1/digital-download',
    });

    return await app.inject({ method: 'GET', url });
  } finally {
    await app.close();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.order.mockResolvedValue(paidOrder);
  mocks.entitlements.mockResolvedValue([asset]);
  mocks.download.mockResolvedValue({
    downloadUrl: 'https://storage.example/image.webp',
  });
});

describe('Digital download API', () => {
  it('redirects a valid paid order without login', async () => {
    const res = await request(path());
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('https://storage.example/image.webp');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(mocks.download).toHaveBeenCalledWith(
      userId, asset.id, undefined
    );
  });

  it('rejects a missing token', async () => {
    const res = await request(path().split('?')[0]);
    expect(res.statusCode).toBe(403);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('rejects an invalid token', async () => {
    const res = await request(
      path().split('?')[0] + '?token=' + 'a'.repeat(64)
    );
    expect(res.statusCode).toBe(403);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('rejects an unpaid order', async () => {
    mocks.order.mockResolvedValue({
      ...paidOrder,
      status: 'PENDING',
      paymentStatus: 'PENDING',
    });
    expect((await request(path())).statusCode).toBe(403);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('rejects unavailable entitlements', async () => {
    mocks.entitlements.mockResolvedValue([]);
    expect((await request(path())).statusCode).toBe(404);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('lists multiple files and downloads the selected file', async () => {
    mocks.entitlements.mockResolvedValue([
      asset,
      { ...asset, id: 'entitlement-2', assetName: 'Ganesh' },
    ]);

    const list = await request(path());
    expect(list.statusCode).toBe(200);
    expect(list.body).toContain('Maa Lakshmi');
    expect(list.body).toContain('Ganesh');

    const res = await request(path() + '&file=entitlement-2:single');
    expect(res.statusCode).toBe(302);
    expect(mocks.download).toHaveBeenCalledWith(
      userId, 'entitlement-2', undefined
    );
  });

  it('rejects an invalid file selection', async () => {
    expect((await request(path() + '&file=abc')).statusCode).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('rejects an out-of-range file selection', async () => {
    expect((await request(path() + '&file=unknown:single')).statusCode).toBe(404);
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
