import { Suspense } from 'react';
import InteractiveRouteClient from '../components/InteractiveRouteClient';
import { getRouteMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getRouteMetadata(
    'Free Online Kundli | Astro Sushil',
    'Generate a free online Kundli using Astro Sushil’s deterministic Vedic astrology engine.',
    '/free-online-kundli/',
  );
}

export const dynamic = 'force-dynamic';
export default function FreeKundliRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="kundli" />
    </Suspense>
  );
}
