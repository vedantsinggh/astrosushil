import InteractiveRouteClient from '../../components/InteractiveRouteClient';
import { getNoIndexMetadata } from '../../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Report Request Received | Astro Sushil',
    'Your personalized astrology report request status.',
    '/report/generated-successfully/',
  );
}

export default function ReportGeneratedSuccessfullyPage() {
  return <InteractiveRouteClient type="reportThankYou" />;
}
