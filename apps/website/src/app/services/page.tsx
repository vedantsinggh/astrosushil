import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('services', {
    title: 'Astrology Services | Astro Sushil',
    description: 'Explore Astro Sushil astrology consultations, reports, remedies and services.',
  });
}

export default function ServicesPage() {
  return <PublicLegacyClient page="services" />;
}
