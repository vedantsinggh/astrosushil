import PublicDynamicClient from '../../components/PublicDynamicClient';
import { getCategoryDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';

type Props = { params: Promise<{ categorySlug: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props) {
  const { categorySlug } = await params;

  return publicResourceMetadata(
    await getCategoryDetails(categorySlug),
    'Astrology Products Category | Astro Sushil',
    `/products/${categorySlug}/`,
  );
}

export default async function ProductCategoryPage({ params }: Props) {
  const { categorySlug } = await params;
  const category = requirePublicResource(await getCategoryDetails(categorySlug));

  return <PublicDynamicClient page="category" initialData={category} />;
}
