import { Suspense } from 'react';
import InteractiveRouteClient from '../../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Kundli Report | Astro Sushil',
    'Your personalized Kundli report from Astro Sushil.',
    '/kundli/report/',
  );
}
export const dynamic = 'force-dynamic';
export default function KundliReportRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="kundliReport" />
    </Suspense>
  );
}
