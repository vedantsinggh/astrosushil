import PublicDynamicClient from '../components/PublicDynamicClient';
import { Suspense } from 'react';
import { getRouteMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getRouteMetadata(
    'Astrology Shop | Yantras, Remedies and Spiritual Products',
    'Explore astrology products, yantras, remedies and spiritual items from Astro Sushil.',
    '/shop/',
  );
}

export default function ShopPage() {
  return (
    <Suspense fallback={null}>
      <PublicDynamicClient page="shop" />
    </Suspense>
  );
}
