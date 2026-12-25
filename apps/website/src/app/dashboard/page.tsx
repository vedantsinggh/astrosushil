import ProtectedRouteClient from '../components/ProtectedRouteClient';
import UserDashboard from '../../components/migrated/UserDashboard';
import { getNoIndexMetadata } from '../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata('My Account | Astro Sushil', 'Manage your Astro Sushil account.', '/dashboard/');
}

export default function DashboardPage() {
  return (
    <ProtectedRouteClient>
      <UserDashboard />
    </ProtectedRouteClient>
  );
}
