import ProtectedRouteClient from '../components/ProtectedRouteClient';
import MyWebinars from '../../components/migrated/MyWebinars';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'My Webinars | Astro Sushil',
    'View your purchased Astro Sushil webinars.',
    '/my-webinars/',
  );
}

export default function MyWebinarsPage() {
  return (
    <ProtectedRouteClient>
      <MyWebinars />
    </ProtectedRouteClient>
  );
}
