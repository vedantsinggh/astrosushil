import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getWebinarDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ slugOrId: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { slugOrId } = await params;
  return publicResourceMetadata(
    await getWebinarDetails(slugOrId),
    'Webinar | Astro Sushil',
    `/webinars/${slugOrId}/`,
  );
}
export default async function WebinarDetailPage({ params }: Props) {
  const { slugOrId } = await params;
  const webinar = requirePublicResource(await getWebinarDetails(slugOrId));
  return <PublicDynamicClient page="webinar" initialData={webinar} />;
}
