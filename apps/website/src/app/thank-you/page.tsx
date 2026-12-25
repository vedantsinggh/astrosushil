import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Thank You | Astro Sushil',
    'Your Astro Sushil request has been received.',
    '/thank-you/',
  );
}
export default function ThankYouRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="thankYou" />
    </Suspense>
  );
}
