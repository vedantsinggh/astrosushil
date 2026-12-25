import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export async function generateMetadata() {
  return getPublicMetadata('terms', {
    title: 'Terms & Conditions | Astro Sushil',
    description: 'Read the terms and conditions for Astro Sushil services and products.',
  });
}

export default function TermsPage() {
  return <PublicLegacyClient page="terms" />;
}
