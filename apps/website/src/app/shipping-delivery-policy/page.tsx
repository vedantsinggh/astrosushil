import PublicLegacyClient from '../components/PublicLegacyClient';
import { getPublicMetadata } from '../../../lib/public-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('shipping', {
    title: 'Shipping & Delivery Policy | Astro Sushil',
    description: 'Review Astro Sushil product shipping and delivery information.',
  });
}

export default function ShippingPage() {
  return <PublicLegacyClient page="shipping" />;
}
