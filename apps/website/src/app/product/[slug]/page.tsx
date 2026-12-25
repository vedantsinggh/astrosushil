import PublicDynamicClient from '../../components/PublicDynamicClient';
import { Suspense } from 'react';
import { getProductDetails } from '../../../../lib/api/server';
import { publicResourceMetadata, requirePublicResource } from '../../../../lib/api/route-resource';
type Props = { params: Promise<{ slug: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return publicResourceMetadata(
    await getProductDetails(slug),
    'Astrology Product | Astro Sushil',
    `/product/${slug}/`,
  );
}
export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;
  const product = requirePublicResource(await getProductDetails(slug));
  return (
    <Suspense fallback={null}>
      <PublicDynamicClient page="product" initialData={product} />
    </Suspense>
  );
}
