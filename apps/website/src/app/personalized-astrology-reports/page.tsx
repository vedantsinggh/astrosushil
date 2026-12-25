import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('reports', {
    title: 'Personalized Astrology Reports | Astro Sushil',
    description: 'Explore personalized Vedic astrology reports from Astro Sushil.',
  });
}
export default function ReportsPage() {
  return <PublicLegacyClient page="reports" />;
}
