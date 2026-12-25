import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getConsultationDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ id: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  return publicResourceMetadata(
    await getConsultationDetails(id),
    'Astrology Consultation | Astro Sushil',
    `/online-consultations/${id}/`,
  );
}
export default async function ConsultationDetailPage({ params }: Props) {
  const { id } = await params;
  const consultation = requirePublicResource(await getConsultationDetails(id));
  return <PublicDynamicClient page="consultation" initialData={consultation} />;
}
