import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Order Successful | Astro Sushil',
    'Your Astro Sushil order status.',
    '/order-success/',
  );
}
export default function OrderSuccessRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="orderSuccess" />
    </Suspense>
  );
}
