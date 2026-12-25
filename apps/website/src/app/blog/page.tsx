import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';

export async function generateMetadata() {
  return getPublicMetadata('blog', {
    title: 'Astrology Blogs | Astro Sushil',
    description: 'Astrology articles, Kundli guides, horoscope insights and Vedic remedies.',
  });
}

export default function BlogListPage() {
  return <PublicLegacyClient page="blogs" />;
}
