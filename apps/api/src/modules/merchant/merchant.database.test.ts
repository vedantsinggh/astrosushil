import { PrismaClient, ProductType } from '@prisma/client';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../../config';
import { merchantService, recoverStaleMerchantClaims } from './merchant.service';

const testUrl = process.env.MERCHANT_TEST_DATABASE_URL;
const safeUrl = (() => {
  if (!testUrl) return false;
  try { const url = new URL(testUrl); return ['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname.replace(/^\//, '').startsWith('merchant_phase2_'); }
  catch { return false; }
})();
const suite = safeUrl ? describe : describe.skip;
let db: PrismaClient;
const ids: string[] = [];
async function product(suffix = crypto.randomUUID()) {
  const id = `merchant-test-${suffix}`;
  const row = await db.product.create({ data: { id, slug: id, catalogId: id, title: 'Merchant test product', category: 'PHYSICAL', productType: ProductType.PHYSICAL, requiresShipping: true, mrp: 120000, price: 100000, stock: 3, isPublished: true, isAvailable: true, thumbnailUrl: 'https://cdn.astrosushil.com/merchant-test.webp' } });
  ids.push(id);
  return row;
}
async function jobFor(productId: string) { return db.merchantSyncJob.findUniqueOrThrow({ where: { productId } }); }

suite('Merchant PostgreSQL outbox and triggers', () => {
  beforeAll(async () => { db = new PrismaClient({ datasources: { db: { url: testUrl! } } }); await db.$connect(); });
  afterAll(async () => {
    if (db) {
      await db.merchantSyncJob.deleteMany({ where: { productId: { in: ids } } });
      await db.product.deleteMany({ where: { id: { in: ids } } });
      await db.merchantSyncJob.deleteMany({ where: { productId: { in: ids } } });
      await db.$disconnect();
    }
  });

  it('has product and variant triggers installed on migrated schema', async () => {
    const triggers = await db.$queryRaw<Array<{ tgname: string }>>`SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('merchant_sync_products','merchant_sync_product_variants')`;
    expect(triggers.map((row) => row.tgname).sort()).toEqual(['merchant_sync_product_variants', 'merchant_sync_products']);
  });
  it('creates a durable queue row and coalesces duplicate enqueue requests', async () => {
    const row = await product();
    await db.merchantSyncJob.createMany({ data: [{ productId: row.id }, { productId: row.id }], skipDuplicates: true });
    expect(await db.merchantSyncJob.count({ where: { productId: row.id } })).toBe(1);
    expect((await jobFor(row.id)).status).toBe('PENDING');
  });
  it('rolls back product and queue-trigger writes together', async () => {
    const id = `merchant-test-rollback-${crypto.randomUUID()}`;
    await expect(db.$transaction(async (tx) => {
      await tx.product.create({ data: { id, slug: id, catalogId: id, title: 'Rollback', category: 'PHYSICAL', productType: ProductType.PHYSICAL, requiresShipping: true, mrp: 10000, price: 10000, stock: 1 } });
      throw new Error('abort transaction');
    })).rejects.toThrow('abort transaction');
    expect(await db.product.count({ where: { id } })).toBe(0);
    expect(await db.merchantSyncJob.count({ where: { productId: id } })).toBe(0);
  });
  it('queues product updates, variant changes, checkout stock deduction and restoration', async () => {
    const row = await product();
    const initial = await jobFor(row.id);
    await db.product.update({ where: { id: row.id }, data: { price: 99000 } });
    const changed = await jobFor(row.id);
    expect(changed.version).toBe(initial.version + 1);
    const variant = await db.productVariant.create({ data: { productId: row.id, name: 'size', value: 'small', mrp: 50000, price: 40000, stock: 1 } });
    const variantAdded = await jobFor(row.id);
    expect(variantAdded.version).toBe(changed.version + 1);
    await db.productVariant.update({ where: { id: variant.id }, data: { stock: 0 } });
    const soldOut = await jobFor(row.id);
    expect(soldOut.version).toBe(variantAdded.version + 1);
    await db.product.update({ where: { id: row.id }, data: { stock: { increment: 1 } } });
    expect((await jobFor(row.id)).version).toBe(soldOut.version + 1);
    await expect(db.$transaction(async (tx) => { await tx.product.update({ where: { id: row.id }, data: { stock: 99 } }); throw new Error('checkout rollback'); })).rejects.toThrow('checkout rollback');
    expect((await db.product.findUniqueOrThrow({ where: { id: row.id } })).stock).toBe(4);
    expect((await jobFor(row.id)).version).toBe(soldOut.version + 1);
  });
  it('preserves updates made while an item is processing and recovers stale claims after restart', async () => {
    const row = await product();
    const claimed = await db.merchantSyncJob.update({ where: { productId: row.id }, data: { status: 'PROCESSING', lockedAt: new Date(Date.now() - 11 * 60_000) } });
    await db.product.update({ where: { id: row.id }, data: { price: 89000 } });
    const changedDuringSync = await jobFor(row.id);
    expect(changedDuringSync.status).toBe('PROCESSING');
    expect(changedDuringSync.version).toBe(claimed.version + 1);
    const recovered = await recoverStaleMerchantClaims(new Date(), db);
    expect(recovered.count).toBeGreaterThanOrEqual(1);
    expect((await jobFor(row.id)).status).toBe('PENDING');
  });
  it('keeps a deletion tombstone and last-submitted marker after product removal', async () => {
    const row = await product();
    await db.merchantSyncJob.update({ where: { productId: row.id }, data: { status: 'SUBMITTED', lastSubmittedAt: new Date() } });
    const before = await jobFor(row.id);
    await db.product.delete({ where: { id: row.id } });
    const tombstone = await jobFor(row.id);
    expect(tombstone.status).toBe('PENDING');
    expect(tombstone.lastSubmittedAt).not.toBeNull();
    expect(tombstone.version).toBeGreaterThan(before.version);
  });
  it('lets concurrent claims take distinct jobs and disabled Merchant leaves normal product writes unaffected', async () => {
    const first = await product(); const second = await product();
    const claims = await Promise.all([1, 2].map(() => db.$queryRaw<Array<{ id: string; productId: string }>>`
      UPDATE merchant_sync_jobs SET status = 'PROCESSING', "lockedAt" = NOW()
      WHERE id = (SELECT id FROM merchant_sync_jobs WHERE status = 'PENDING' ORDER BY "availableAt" FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id, "productId"`));
    expect(claims.flat().map((claim) => claim.productId)).toHaveLength(2);
    expect(new Set(claims.flat().map((claim) => claim.productId)).size).toBe(2);
    await expect(merchantService.processNext()).resolves.toBe(false);
    expect(await db.product.count({ where: { id: { in: [first.id, second.id] } } })).toBe(2);
  });

  it('processes queue items through pause, disabled and dry-run gates without any Google request', async () => {
    await db.merchantSyncJob.updateMany({ where: { status: 'PENDING' }, data: { status: 'SKIPPED' } });
    const row = await product();
    const previous = { enabled: config.GOOGLE_MERCHANT_ENABLED, dryRun: config.GOOGLE_MERCHANT_DRY_RUN };
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    try {
      await merchantService.setPaused(true);
      Object.assign(config, { GOOGLE_MERCHANT_ENABLED: false, GOOGLE_MERCHANT_DRY_RUN: true });
      expect(await merchantService.processNext()).toBe(false);
      Object.assign(config, { GOOGLE_MERCHANT_ENABLED: true });
      expect(await merchantService.processNext()).toBe(false);
      await merchantService.setPaused(false);
      expect(await merchantService.processNext()).toBe(true);
      const queued = await jobFor(row.id);
      expect(queued.status).toBe('PENDING');
      expect(queued.lastSubmittedAt).toBeNull();
      expect(queued.lastError).toContain('Dry-run');
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      Object.assign(config, { GOOGLE_MERCHANT_ENABLED: previous.enabled, GOOGLE_MERCHANT_DRY_RUN: previous.dryRun });
      await merchantService.setPaused(true);
      vi.unstubAllGlobals();
    }
  });

  it('submits with mocked Google responses, honors 429 backoff, unpublishes and deletes submitted products', async () => {
    await db.merchantSyncJob.updateMany({ where: { status: 'PENDING' }, data: { status: 'SKIPPED' } });
    const first = await product();
    const second = await product();
    await db.merchantSyncJob.update({ where: { productId: second.id }, data: { status: 'SKIPPED' } });
    const directory = await mkdtemp(path.join(tmpdir(), 'merchant-worker-test-'));
    const credentialsPath = path.join(directory, 'credentials.json');
    await writeFile(credentialsPath, JSON.stringify({ client_id: 'test-client', client_secret: 'test-secret', refresh_token: 'test-refresh' }));
    const insertStatuses = [429, 200, 200];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 });
      if (url.includes('/datasources/v1/')) return new Response(JSON.stringify({ name: 'accounts/42/dataSources/77', input: 'API', primaryProductDataSource: { feedLabel: 'IN', contentLanguage: 'en', countries: ['IN'] } }), { status: 200 });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      if (url.includes('productInputs:insert')) {
        const status = insertStatuses.shift() ?? 200;
        return status === 429 ? new Response('{}', { status, headers: { 'retry-after': '5' } }) : new Response(JSON.stringify({ name: 'accounts/42/productInputs/mock' }), { status });
      }
      throw new Error(`Unexpected mocked Merchant request: ${url}`);
    });
    const previous = { enabled: config.GOOGLE_MERCHANT_ENABLED, dryRun: config.GOOGLE_MERCHANT_DRY_RUN, account: config.GOOGLE_MERCHANT_ACCOUNT_ID, source: config.GOOGLE_MERCHANT_DATA_SOURCE_ID, credentials: config.GOOGLE_MERCHANT_CREDENTIALS_FILE };
    vi.stubGlobal('fetch', fetcher);
    try {
      Object.assign(config, { GOOGLE_MERCHANT_ENABLED: true, GOOGLE_MERCHANT_DRY_RUN: false, GOOGLE_MERCHANT_ACCOUNT_ID: '42', GOOGLE_MERCHANT_DATA_SOURCE_ID: '77', GOOGLE_MERCHANT_CREDENTIALS_FILE: credentialsPath });
      await merchantService.setPaused(false);
      expect(await merchantService.processNext()).toBe(true);
      const retried = await jobFor(first.id);
      expect(retried.status).toBe('PENDING');
      expect(retried.attempts).toBe(1);
      expect(retried.availableAt.getTime()).toBeGreaterThan(Date.now() + 4000);
      await db.merchantSyncJob.update({ where: { productId: first.id }, data: { availableAt: new Date() } });
      expect(await merchantService.processNext()).toBe(true);
      expect((await jobFor(first.id)).status).toBe('SUBMITTED');
      expect((await jobFor(first.id)).lastSubmittedAt).not.toBeNull();

      await db.product.update({ where: { id: first.id }, data: { isPublished: false } });
      expect(await merchantService.processNext()).toBe(true);
      expect((await jobFor(first.id)).status).toBe('SKIPPED');

      await db.merchantSyncJob.update({ where: { productId: second.id }, data: { status: 'PENDING', availableAt: new Date() } });
      expect(await merchantService.processNext()).toBe(true);
      expect((await jobFor(second.id)).status).toBe('SUBMITTED');
      await db.product.delete({ where: { id: second.id } });
      expect((await jobFor(second.id)).status).toBe('PENDING');
      expect(await merchantService.processNext()).toBe(true);
      expect(await db.merchantSyncJob.findUnique({ where: { productId: second.id } })).toBeNull();
      expect(fetcher.mock.calls.some(([url, init]) => String(url).includes('/productInputs/') && init?.method === 'DELETE')).toBe(true);
      expect(fetcher.mock.calls.some(([url]) => String(url).includes('productInputs:insert'))).toBe(true);
    } finally {
      Object.assign(config, { GOOGLE_MERCHANT_ENABLED: previous.enabled, GOOGLE_MERCHANT_DRY_RUN: previous.dryRun, GOOGLE_MERCHANT_ACCOUNT_ID: previous.account, GOOGLE_MERCHANT_DATA_SOURCE_ID: previous.source, GOOGLE_MERCHANT_CREDENTIALS_FILE: previous.credentials });
      await merchantService.setPaused(true);
      vi.unstubAllGlobals();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
