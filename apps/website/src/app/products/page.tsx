import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';
import { Suspense } from 'react';
export async function generateMetadata() {
  return getPublicMetadata('products', {
    title: 'Astrology Products | Astro Sushil',
    description: 'Explore yantras, remedies and spiritual products from Astro Sushil.',
  });
}
export default function ProductsPage() {
  return (
    <Suspense fallback={null}>
      <PublicLegacyClient page="products" />
    </Suspense>
  );
}
