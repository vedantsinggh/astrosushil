import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export async function generateMetadata() {
  return getPublicMetadata('privacy-policy', {
    title: 'Privacy Policy | Astro Sushil',
    description: 'Read the Astro Sushil privacy policy and data protection practices.',
  });
}

export default function PrivacyPage() {
  return <PublicLegacyClient page="privacy" />;
}
