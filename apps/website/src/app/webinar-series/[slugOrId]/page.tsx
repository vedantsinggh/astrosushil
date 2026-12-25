import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getWebinarSeriesDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ slugOrId: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { slugOrId } = await params;
  return publicResourceMetadata(
    await getWebinarSeriesDetails(slugOrId),
    'Webinar Series | Astro Sushil',
    `/webinar-series/${slugOrId}/`,
  );
}
export default async function WebinarSeriesPage({ params }: Props) {
  const { slugOrId } = await params;
  const series = requirePublicResource(await getWebinarSeriesDetails(slugOrId));
  return <PublicDynamicClient page="webinarSeries" initialData={series} />;
}
