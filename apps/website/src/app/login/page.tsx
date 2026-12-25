import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Sign In | Astro Sushil',
    'Sign in securely to your Astro Sushil account.',
    '/login/',
  );
}

export default function LoginRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="login" />
    </Suspense>
  );
}
