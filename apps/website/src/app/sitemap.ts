import type { MetadataRoute } from 'next';
import { getServerApiBaseUrl, siteUrl } from '../../lib/api/server';
import { lastKnownPublicPaths } from '../../lib/seo/last-known-sitemap';

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const urls: MetadataRoute.Sitemap = lastKnownPublicPaths.map((path) => ({
    url: siteUrl(path),
    lastModified: new Date(),
  }));
  const knownUrls = new Set(urls.map((entry) => entry.url));
  const appendUrl = (path: string): void => {
    const url = siteUrl(path);
    if (knownUrls.has(url)) return;
    knownUrls.add(url);
    urls.push({ url, lastModified: new Date() });
  };
  const baseUrl = getServerApiBaseUrl();
  if (!baseUrl) return urls;

  const appendCollection = async (
    path: string,
    getItems: (payload: unknown) => unknown[],
    getPath: (item: Record<string, unknown>) => string | null,
  ): Promise<void> => {
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        next: { revalidate },
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;

      const payload: unknown = await response.json();
      for (const item of getItems(payload)) {
        if (!item || typeof item !== 'object') continue;
        const pathName = getPath(item as Record<string, unknown>);
        if (pathName) appendUrl(pathName);
      }
    } catch {
      // Cached successful fetches remain available through Next's revalidation cache.
    }
  };

  try {
    const response = await fetch(`${baseUrl}/blogs?page=1&limit=100`, {
      next: { revalidate },
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Blog sitemap request failed with HTTP ${response.status}`);
    const payload: unknown = await response.json();
    const data =
      payload && typeof payload === 'object' && 'data' in payload
        ? (payload as { data?: unknown }).data
        : payload;
    const blogs =
      data && typeof data === 'object' && 'blogs' in data ? (data as { blogs?: unknown[] }).blogs : [];
    for (const blog of blogs || []) {
      if (!blog || typeof blog !== 'object') continue;
      const record = blog as Record<string, unknown>;
      if (typeof record.slug !== 'string' || !record.slug) continue;
      appendUrl(`/${record.slug}/`);
    }
  } catch {
    // A sitemap should remain valid when an optional content source is unavailable.
  }

  await appendCollection(
    '/courses',
    (payload) => {
      if (!payload || typeof payload !== 'object' || !('data' in payload)) return [];
      const data = (payload as { data?: unknown }).data;
      return data && typeof data === 'object' && 'items' in data
        ? ((data as { items?: unknown[] }).items ?? [])
        : [];
    },
    (item) => (typeof item.slug === 'string' ? `/courses/${item.slug}/` : null),
  );

  await appendCollection(
    '/products',
    (payload) => {
      if (!payload || typeof payload !== 'object' || !('data' in payload)) return [];
      const data = (payload as { data?: unknown }).data;
      return data && typeof data === 'object' && 'products' in data
        ? ((data as { products?: unknown[] }).products ?? [])
        : [];
    },
    (item) => (typeof item.slug === 'string' ? `/product/${item.slug}/` : null),
  );

  await appendCollection(
    '/report',
    (payload) => {
      if (!payload || typeof payload !== 'object' || !('data' in payload)) return [];
      const data = (payload as { data?: unknown }).data;
      return Array.isArray(data) ? data : [];
    },
    (item) => (typeof item.slug === 'string' ? `/personalized-astrology-reports/${item.slug}/` : null),
  );

  return urls;
}
