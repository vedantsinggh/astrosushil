import InteractiveRouteClient from '../../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Thank You | Astro Sushil',
    'Your Astro Sushil enquiry has been received.',
    '/contact-us/thank-you/',
  );
}

export default function ContactThankYouPage() {
  return <InteractiveRouteClient type="thankYou" />;
}
