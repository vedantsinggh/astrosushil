import InteractiveRouteClient from '../../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Consultation Booking Successful | Astro Sushil',
    'Your Astro Sushil consultation booking status.',
    '/online-consultations/booking-successful/',
  );
}

export default function ConsultationBookingSuccessfulPage() {
  return <InteractiveRouteClient type="consultationThankYou" />;
}
