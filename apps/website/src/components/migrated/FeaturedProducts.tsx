'use client';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { useProductStore, type ProductRecord } from '../../store/useProductStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useWishlistStore } from '../../store/useWishlistStore';
import ProductCard from './ProductCard';
import LoginRequiredModal from '../../utils/LoginRequiredModal';
const id = (value: unknown): string => (typeof value === 'string' ? value : '');
const price = (product: ProductRecord): { sale: number | undefined; mrp: number | undefined } => {
  const variants = product.variants || [];
  if (product.hasVariants && variants.length)
    return {
      sale: Math.min(...variants.map((item) => Number(item.price || 0))),
      mrp: Math.min(...variants.map((item) => Number(item.mrp || 0))),
    };
  return {
    sale: typeof product.price === 'number' ? product.price : undefined,
    mrp: typeof product.mrp === 'number' ? product.mrp : undefined,
  };
};
export default function FeaturedProducts({
  bgImage = '/Image/productbg.webp',
}: {
  bgImage?: string;
}): React.JSX.Element {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { products, loading, getProducts } = useProductStore();
  const getWishlist = useWishlistStore((state) => state.getWishlist);
  const [login, setLogin] = useState(false);
  useEffect(() => {
    void getProducts({ limit: 100 });
    if (user) void getWishlist();
  }, [getProducts, getWishlist, user]);
  const featured = products.filter((product) => product.isFeatured === true && product.isPublished !== false);
  return (
    <section className="relative w-full overflow-hidden" aria-label="Featured Products">
      <img src={bgImage} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover" />
      <div className="relative z-10 max-w-7xl mx-auto px-5 py-16">
        <div className="text-center mb-12">
          <span className="text-sm font-body font-semibold text-white uppercase tracking-[0.2em]">
            Our Products
          </span>
          <h2 className="font-heading text-white text-3xl sm:text-4xl md:text-5xl font-bold">
            Explore Our Featured <span className="text-gold">Astrology Products</span>
          </h2>
          <p className="text-white font-body text-sm md:text-xl max-w-5xl mx-auto">
            Our astrology platform offers a complete digital experience for personalized guidance, learning,
            and spiritual growth.
          </p>
          <button
            type="button"
            onClick={() => router.push('/products/')}
            className="mt-4 text-white border border-gold rounded-full px-5 py-2 text-xs"
          >
            View More
          </button>
        </div>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((n) => (
              <div key={n} className="aspect-[4/3] rounded-2xl animate-pulse bg-white/10" />
            ))}
          </div>
        ) : featured.length === 0 ? (
          <p className="text-white/40 text-center py-16">No featured products available.</p>
        ) : (
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {featured.slice(0, 6).map((product) => {
              const value = price(product);
              const productId = id(product._id || product.id);
              return (
                <ProductCard
                  key={productId}
                  user={user}
                  onLoginRequired={() => setLogin(true)}
                  _id={productId}
                  image={id(product.thumbnail) || id(product.images?.[0])}
                  title={id(product.name)}
                  originalPrice={value.mrp}
                  salePrice={value.sale}
                  gstType={
                    typeof product.gst === 'object' && product.gst
                      ? id((product.gst as Record<string, unknown>).type)
                      : undefined
                  }
                  type={id(product.type) || 'physical'}
                  rating={Number(product.rating || 0)}
                  reviewsCount={Number(product.reviewsCount || 0)}
                  variants={product.variants}
                  hasVariants={product.hasVariants === true}
                  onBook={() => router.push(`/product/${id(product.slug)}/`)}
                />
              );
            })}
          </motion.div>
        )}
      </div>
      <LoginRequiredModal
        isOpen={login}
        onClose={() => setLogin(false)}
        title="Login Required"
        message="Please login to add items to your cart and continue shopping."
        redirectTo="/dashboard/"
      />
    </section>
  );
}
