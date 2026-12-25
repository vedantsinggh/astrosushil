import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getReportDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ slug: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return publicResourceMetadata(
    await getReportDetails(slug),
    'Personalized Astrology Report | Astro Sushil',
    `/personalized-astrology-reports/${slug}/`,
  );
}
export default async function ReportDetailPage({ params }: Props) {
  const { slug } = await params;
  const report = requirePublicResource(await getReportDetails(slug));
  return <PublicDynamicClient page="report" initialData={report} />;
}
