import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Secure Checkout | Astro Sushil',
    'Complete your Astro Sushil order securely.',
    '/checkout/',
  );
}

export const dynamic = 'force-dynamic';
export default function CheckoutRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="checkout" />
    </Suspense>
  );
}
