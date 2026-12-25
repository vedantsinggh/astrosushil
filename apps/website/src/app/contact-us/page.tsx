import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('contact-us', {
    title: 'Contact Astro Sushil',
    description: 'Contact Astro Sushil for astrology consultations, support and enquiries.',
  });
}

export default function ContactPage() {
  return <PublicLegacyClient page="contact" />;
}
