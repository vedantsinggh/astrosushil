import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';
export async function generateMetadata() {
  return getPublicMetadata('webinars', {
    title: 'Live Webinars | Astro Sushil',
    description: 'Join live Vedic astrology webinars and learning sessions with Astro Sushil.',
  });
}
export default function WebinarsPage() {
  return <PublicLegacyClient page="webinars" />;
}
