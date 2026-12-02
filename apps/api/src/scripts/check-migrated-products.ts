/**
 * One-off, operator-run check of the shop products carried over from the website's MongoDB.
 *
 *  1. Lists every website product (from the migration's JSON backup) that has no product row here
 *     (matched on legacyId, then slug), and every one that is here but hidden (not published or not
 *     available), with the reason.
 *  2. Restores each migrated product's original creation date: the first migration stored the
 *     migration time, so "newest first" lists were in migration order. Only `createdAt` changes.
 *
 * Usage (dry run is the default and writes nothing):
 *   npx tsx src/scripts/check-migrated-products.ts --backup-dir=/path/to/mongo-json-backup [--execute]
 *   node apps/api/dist/scripts/check-migrated-products.js --backup-dir=...   (inside the API image)
 */
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

type Doc = Record<string, unknown>;

function dateOf(value: unknown): Date | null {
  if (value && typeof value === 'object' && '$date' in (value as Doc)) {
    const inner = (value as { $date: unknown }).$date;
    return dateOf(typeof inner === 'object' && inner && '$numberLong' in (inner as Doc) ? Number((inner as Doc).$numberLong) : inner);
  }
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function idOf(value: unknown): string {
  if (value && typeof value === 'object' && '$oid' in (value as Doc)) return String((value as Doc).$oid);
  return String(value);
}

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const dirArg = args.find((a) => a.startsWith('--backup-dir='));
  if (!dirArg) throw new Error('Give --backup-dir=<directory holding products.json>');
  const file = path.join(dirArg.slice('--backup-dir='.length), 'products.json');
  const products = JSON.parse(fs.readFileSync(file, 'utf8')) as Doc[];

  const prisma = new PrismaClient();
  try {
    let missing = 0;
    let hidden = 0;
    let toFix = 0;
    for (const prod of products) {
      const legacyId = idOf(prod._id);
      const slug = prod.slug ? String(prod.slug) : null;
      const row =
        (await prisma.product.findFirst({ where: { legacyId } })) ??
        (slug ? await prisma.product.findFirst({ where: { slug } }) : null);
      const label = `${String(prod.name ?? '(no name)')} [${legacyId}${slug ? `, ${slug}` : ''}]`;
      if (!row) {
        missing += 1;
        console.log(`MISSING   ${label} (website createdAt ${String(dateOf(prod.createdAt)?.toISOString() ?? '?')})`);
        continue;
      }
      if (row.legacyId !== legacyId) {
        console.log(`MERGED    ${label} matched product ${row.id} by slug, whose legacyId is ${row.legacyId ?? 'none'}`);
      }
      if (!row.isPublished || !row.isAvailable) {
        hidden += 1;
        console.log(`HIDDEN    ${label} isPublished=${row.isPublished} isAvailable=${row.isAvailable}`);
      }
      const created = dateOf(prod.createdAt);
      if (created && row.createdAt.getTime() !== created.getTime() && row.legacyId === legacyId) {
        toFix += 1;
        if (execute) await prisma.product.update({ where: { id: row.id }, data: { createdAt: created } });
      }
    }
    console.log(
      `\n${products.length} website products: ${missing} missing, ${hidden} hidden, ${toFix} creation dates ${execute ? 'restored' : 'to restore (run with --execute)'}.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
