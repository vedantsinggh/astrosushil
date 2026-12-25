import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getCourseDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ slug: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return publicResourceMetadata(
    await getCourseDetails(slug),
    'Astrology Course | Astro Sushil',
    `/courses/${slug}/`,
  );
}
export default async function CourseDetailPage({ params }: Props) {
  const { slug } = await params;
  const course = requirePublicResource(await getCourseDetails(slug));
  return <PublicDynamicClient page="course" initialData={course} />;
}
