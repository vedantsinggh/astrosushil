import BookingForm from '../../../components/migrated/BookingForm';
import { getReportDetails } from '../../../../lib/api/server';
import { requirePublicResource } from '../../../../lib/api/route-resource';
import { getNoIndexMetadata } from '../../../../lib/public-metadata';

type Props = { params: Promise<{ slug: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;

  return getNoIndexMetadata(
    'Order Astrology Report | Astro Sushil',
    'Securely order a personalized astrology report from Astro Sushil.',
    `/report-order/${slug}/`,
  );
}

export default async function ReportOrderPage({ params }: Props) {
  const { slug } = await params;
  const report = requirePublicResource(await getReportDetails(slug));

  return <BookingForm initialData={report} />;
}
