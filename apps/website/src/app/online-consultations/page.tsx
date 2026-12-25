import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';
import { Suspense } from 'react';
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('online-consultations', {
    title: 'Online Astrology Consultations | Astro Sushil',
    description: 'Book a personal Vedic astrology consultation with Astro Sushil.',
  });
}
export default function ConsultationsPage() {
  return (
    <Suspense fallback={null}>
      <PublicLegacyClient page="consultations" />
    </Suspense>
  );
}
