import assert from 'node:assert/strict';
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const appRoot = path.resolve(process.cwd(), 'src/app');

async function walk(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(target)));
    else files.push(target);
  }
  return files;
}

test('supported legacy route owners exist in the App Router tree', async () => {
  const required = [
    'page.tsx',
    'about-us/page.tsx',
    'blog/page.tsx',
    '[slug]/page.tsx',
    'courses/[slug]/page.tsx',
    'webinars/[slugOrId]/page.tsx',
    'webinar-series/[slugOrId]/page.tsx',
    'product/[slug]/page.tsx',
    'products/[categorySlug]/page.tsx',
    'online-consultations/[id]/page.tsx',
    'personalized-astrology-reports/[slug]/page.tsx',
    'report-order/[slug]/page.tsx',
    'dashboard/page.tsx',
    'dashboard/orders/[orderId]/page.tsx',
  ];

  for (const relative of required) {
    await assert.doesNotReject(access(path.join(appRoot, ...relative.split('/'))));
  }
});

test('intentionally discontinued Kundli Matching has no active App Router owner', async () => {
  const files = await walk(appRoot);
  const source = (
    await Promise.all(
      files
        .filter((file) => /\.(ts|tsx)$/.test(file))
        .map((file) => import('node:fs/promises').then(({ readFile }) => readFile(file, 'utf8'))),
    )
  ).join('\n');
  assert.doesNotMatch(source, /kundli-matching|kundli-match\/report|reports\/match/);
});

test('active Next sources contain no React Router or Helmet imports', async () => {
  const files = await walk(appRoot);
  const source = (
    await Promise.all(
      files
        .filter((file) => /\.(ts|tsx)$/.test(file))
        .map((file) => import('node:fs/promises').then(({ readFile }) => readFile(file, 'utf8'))),
    )
  ).join('\n');
  assert.doesNotMatch(source, /react-router-dom|react-helmet(?:-async)?/);
});

test('public SEO routes render at runtime instead of caching build-time fallback metadata', async () => {
  const pages = [
    'page.tsx',
    'about-us/page.tsx',
    'blog/page.tsx',
    'courses/page.tsx',
    'online-consultations/page.tsx',
    'personalized-astrology-reports/page.tsx',
    'products/page.tsx',
    'services/page.tsx',
    'webinars/page.tsx',
  ];

  for (const relative of pages) {
    const source = await import('node:fs/promises').then(({ readFile }) =>
      readFile(path.join(appRoot, ...relative.split('/')), 'utf8'),
    );
    assert.match(source, /export const dynamic = ['"]force-dynamic['"]/);
  }
});
