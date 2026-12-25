import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('cancellation', {
    title: 'Cancellation & Refund Policy | Astro Sushil',
    description: 'Review Astro Sushil cancellation and refund terms.',
  });
}

export default function CancellationPage() {
  return <PublicLegacyClient page="cancellation" />;
}
