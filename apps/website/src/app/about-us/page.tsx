import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('about-us', {
    title: 'About Astro Sushil',
    description: 'Learn about Astro Sushil Kumar Singh and his Vedic astrology practice.',
  });
}

export default function AboutUsPage() {
  return <PublicLegacyClient page="about" />;
}
