import HomepageSections from './home/HomepageSections';
import HeroSection from './home/HeroSection';
import OrganizationSchema from '../components/schema/OrganizationSchema';
import { getHomeBanners, getSeoPage, siteUrl } from '../../lib/api/server';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

const WEBSITE_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': 'https://astrosushil.com/#website',
  url: 'https://astrosushil.com/',
  name: 'Astro Sushil',
  publisher: { '@id': 'https://astrosushil.com/#organization' },
  inLanguage: 'en-IN',
};

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoPage('home');
  const title = seo?.metaTitle || 'Astro Sushil Kumar Singh | Guidance by Sushil Kumar Astrologer';
  const description =
    seo?.metaDescription || 'Astro Sushil Kumar Singh, renowned as one of India’s most trusted astrologers.';
  return {
    title,
    description,
    keywords: seo?.metaKeywords || undefined,
    alternates: { canonical: seo?.canonicalUrl || siteUrl('/') },
    openGraph: {
      title,
      description,
      url: siteUrl('/'),
      type: 'website',
      images: seo?.image?.url ? [seo.image.url] : undefined,
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function HomePage() {
  const banners = await getHomeBanners();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(WEBSITE_SCHEMA) }}
      />
      <OrganizationSchema />
      <HeroSection banners={banners} />
      <HomepageSections />
    </>
  );
}
