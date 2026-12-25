import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Shopping Cart | Astro Sushil',
    'Review your Astro Sushil shopping cart.',
    '/cart/',
  );
}

export const dynamic = 'force-dynamic';
export default function CartRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="cart" />
    </Suspense>
  );
}
