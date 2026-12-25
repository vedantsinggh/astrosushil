import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { siteUrl } from './server';
import type { ServerResourceResult } from './server';

export function requirePublicResource<T>(result: ServerResourceResult<T>): T {
  if (result.status === 'missing') notFound();
  if (result.status === 'failed') {
    throw new Error(`Public API failure (${result.statusCode}): ${result.message}`);
  }
  if (result.status === 'unavailable') {
    throw new Error(`Public API unavailable: ${result.message}`);
  }
  return result.data;
}

export function publicResourceMetadata<T>(
  result: ServerResourceResult<T>,
  fallbackTitle: string,
  path: string,
): Metadata {
  const data = requirePublicResource(result);
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const seo = record.seo && typeof record.seo === 'object' ? (record.seo as Record<string, unknown>) : {};
  const title = String(seo.metaTitle || record.metaTitle || record.title || record.name || fallbackTitle);
  const description = String(
    seo.metaDescription || record.metaDescription || record.shortDescription || record.description || '',
  );
  const resolvedDescription = description || `${title} from Astro Sushil.`;
  return {
    title,
    description: resolvedDescription,
    alternates: { canonical: siteUrl(path) },
    openGraph: { title, description: resolvedDescription, url: siteUrl(path), type: 'website' },
    twitter: {
      card: 'summary_large_image',
      title,
      description: resolvedDescription,
    },
  };
}
