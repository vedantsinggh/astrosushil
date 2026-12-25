import type { Metadata } from 'next';
import { getSeoPage, siteUrl } from './api/server';

export async function getPublicMetadata(
  seoKey: string,
  fallback: { title: string; description?: string },
): Promise<Metadata> {
  const seo = await getSeoPage(seoKey);
  const title = seo?.metaTitle || fallback.title;
  const description = seo?.metaDescription || fallback.description;
  const fallbackPaths: Record<string, string> = {
    'about-us': '/about-us',
    blog: '/blog',
    courses: '/courses',
    services: '/services',
    webinars: '/webinars',
    'online-consultations': '/online-consultations',
    products: '/products',
    reports: '/personalized-astrology-reports',
    'contact-us': '/contact-us',
    terms: '/terms-conditions',
    'privacy-policy': '/privacy-policy',
    shipping: '/shipping-delivery-policy',
    cancellation: '/cancellation-refund-policy',
  };
  const canonical = seo?.canonicalUrl || siteUrl(fallbackPaths[seoKey] || '/');
  return {
    title,
    description,
    keywords: seo?.metaKeywords || undefined,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: 'website' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export function getNoIndexMetadata(title: string, description: string, path: string): Metadata {
  const canonical = siteUrl(path);

  return {
    title,
    description,
    alternates: { canonical },
    robots: {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
      },
    },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export function getRouteMetadata(title: string, description: string, path: string): Metadata {
  const canonical = siteUrl(path);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}
