import PublicDynamicClient from '../components/PublicDynamicClient';

import { getRouteMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getRouteMetadata(
    'Book an Astrology Consultation | Astro Sushil',
    'Book a personal astrology consultation with Astro Sushil.',
    '/book-appointment/',
  );
}

export default function BookAppointmentPage() {
  return <PublicDynamicClient page="appointment" />;
}
