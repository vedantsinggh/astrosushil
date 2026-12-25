import { Suspense } from 'react';
import InteractiveRouteClient from '../../components/InteractiveRouteClient';
import { getRouteMetadata } from '../../../../lib/public-metadata';

export function generateMetadata() {
  return getRouteMetadata(
    'Daily Horoscope | Astro Sushil',
    'Read your daily Vedic astrology horoscope from Astro Sushil.',
    '/reports/daily/',
  );
}

export const dynamic = 'force-dynamic';
export default function DailyHoroscopeRoute() {
  return (
    <Suspense fallback={null}>
      <InteractiveRouteClient type="dailyHoroscope" />
    </Suspense>
  );
}
