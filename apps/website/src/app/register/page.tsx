import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Create an Account | Astro Sushil',
    'Create your secure Astro Sushil account.',
    '/register/',
  );
}

export default function RegisterRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="register" />
    </Suspense>
  );
}
