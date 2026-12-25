'use client';

import { useEffect } from 'react';
import { useSettingStore } from '../store/usSettingStore';

const SITE_URL = 'https://astrosushil.com';
type SeoProps = {
  page?: string;
  canonical?: string;
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  ogTitle?: string;
  ogDescription?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
};
const resolveAssetUrl = (value: unknown): string => {
  if (typeof value !== 'string' || !value) return '';
  if (/^https?:\/\//.test(value)) return value;
  return `${SITE_URL}${value.startsWith('/') ? '' : '/'}${value}`;
};
const setMeta = (selector: string, content: string): void => {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    const [attribute, value] = selector.match(/\[(name|property)=['"]([^'"]+)/) || [];
    if (attribute && value) element.setAttribute(attribute, value);
    document.head.appendChild(element);
  }
  element.content = content;
};

export default function Seo({
  page,
  canonical,
  title,
  description,
  keywords,
  image,
  ogTitle,
  ogDescription,
  twitterTitle,
  twitterDescription,
  twitterImage,
}: SeoProps): null {
  const { seo, fetchSeoByPage } = useSettingStore();
  useEffect(() => {
    if (page) void fetchSeoByPage(page);
  }, [fetchSeoByPage, page]);
  const pageSeo = seo || {};
  const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const imageRecord = record(pageSeo.image);
  const metaTitle =
    title || String(pageSeo.metaTitle || 'Astro Sushil Kumar Singh | Guidance by Sushil Kumar Astrologer');
  const metaDescription =
    description ||
    String(
      pageSeo.metaDescription ||
        'Astro Sushil Kumar Singh, renowned as one of India’s most trusted astrologers.',
    );
  const metaImage = resolveAssetUrl(image || imageRecord.url);
  const metaTwitterImage = resolveAssetUrl(twitterImage || image || pageSeo.twitterImage || imageRecord.url);
  useEffect(() => {
    document.title = metaTitle;
    setMeta('meta[name="description"]', metaDescription);
    setMeta('meta[name="keywords"]', keywords || String(pageSeo.metaKeywords || ''));
    setMeta('meta[property="og:title"]', ogTitle || title || String(pageSeo.ogTitle || metaTitle));
    setMeta(
      'meta[property="og:description"]',
      ogDescription || description || String(pageSeo.ogDescription || metaDescription),
    );
    setMeta('meta[property="og:image"]', metaImage);
    setMeta('meta[name="twitter:title"]', twitterTitle || title || String(pageSeo.twitterTitle || metaTitle));
    setMeta(
      'meta[name="twitter:description"]',
      twitterDescription || description || String(pageSeo.twitterDescription || metaDescription),
    );
    setMeta('meta[name="twitter:image"]', metaTwitterImage);
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = canonical || `${SITE_URL}${window.location.pathname}`;
  }, [
    canonical,
    description,
    keywords,
    metaDescription,
    metaImage,
    metaTitle,
    metaTwitterImage,
    ogDescription,
    ogTitle,
    pageSeo,
    title,
    twitterDescription,
    twitterTitle,
  ]);
  return null;
}
