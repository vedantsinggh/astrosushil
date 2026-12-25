import ProtectedRouteClient from '../../../components/ProtectedRouteClient';
import OrderDetailPage from '../../../../components/migrated/OrderDetailPage';
import { getNoIndexMetadata } from '../../../../../lib/public-metadata';

export function generateMetadata() {
  return getNoIndexMetadata(
    'Order Details | Astro Sushil',
    'View your private Astro Sushil order details.',
    '/dashboard/orders/',
  );
}

export default function DashboardOrderDetailPage() {
  return (
    <ProtectedRouteClient>
      <OrderDetailPage />
    </ProtectedRouteClient>
  );
}
