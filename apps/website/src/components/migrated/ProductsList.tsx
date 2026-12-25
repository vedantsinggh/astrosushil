'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import PageHero from '../../components/HeroPage';
import Pagination from '../../components/Pagination';
import ProductCard from './ProductCard';
import CategoryCard from './CategoryCard';
import { useProductStore, type ProductRecord } from '../../store/useProductStore';
import { useCategoryStore } from '../../store/useCategoryStore';
import { useAuthStore } from '../../store/useAuthStore';
import LoginRequiredModal from '../../utils/LoginRequiredModal';
import { slugifyCategoryName } from '../../utils/categorySlug';

const PAGE_SIZE = 12;
const text = (product: ProductRecord, key: string): string =>
  typeof product[key] === 'string' ? (product[key] as string) : '';
const object = (product: ProductRecord, key: string): Record<string, unknown> =>
  product[key] && typeof product[key] === 'object' ? (product[key] as Record<string, unknown>) : {};
const badge = (product: ProductRecord): string | undefined =>
  product.isBestSeller
    ? 'Best Seller'
    : product.isTrending
      ? 'Trending'
      : product.isFeatured
        ? 'Featured'
        : undefined;
const prices = (product: ProductRecord): { sale?: number; mrp?: number } => {
  const variants = product.variants || [];
  if (product.hasVariants && variants.length)
    return {
      sale: Math.min(...variants.map((variant) => Number(variant.price || 0)).filter(Boolean)),
      mrp: Math.min(...variants.map((variant) => Number(variant.mrp || 0)).filter(Boolean)),
    };
  return { sale: product.price, mrp: product.mrp };
};

export default function ProductsList(): React.JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const { products, loading, getProducts } = useProductStore();
  const { topLevelCategories, loading: categoriesLoading, fetchTopLevelCategories } = useCategoryStore();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showLogin, setShowLogin] = useState(false);
  const type = params?.get('type') === 'digital' ? 'digital' : 'physical';

  useEffect(() => {
    if (!search.trim() && type === 'physical') void fetchTopLevelCategories(type);
    else if (!search.trim()) void getProducts({ type, limit: 1000, displayOrder: type === 'digital' });
  }, [fetchTopLevelCategories, getProducts, search, type]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter(
      (product) =>
        !query ||
        [text(product, 'name'), text(product, 'shortDescription'), text(product, 'category')].some((value) =>
          value.toLowerCase().includes(query),
        ),
    );
  }, [products, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const goCategory = (name: string): void => {
    router.push(`/products/${slugifyCategoryName(name)}?type=${type}`);
  };
  return (
    <>
      <PageHero
        title="Astrology Products"
        subtitle="Discover products selected for your spiritual journey."
        breadcrumbs={[
          { label: 'Home', href: '/' },
          { label: 'Products', href: '/products/' },
        ]}
      />
      <main className="w-full bg-white px-5 py-10 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => router.push('/products/?type=physical')}
                className={`rounded-full px-5 py-2 text-sm ${type === 'physical' ? 'bg-primary text-white' : 'bg-secondary text-primary'}`}
              >
                Physical Products
              </button>
              <button
                type="button"
                onClick={() => router.push('/products/?type=digital')}
                className={`rounded-full px-5 py-2 text-sm ${type === 'digital' ? 'bg-primary text-white' : 'bg-secondary text-primary'}`}
              >
                Digital Products
              </button>
            </div>
            <div className="relative w-full max-w-sm">
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search products…"
                aria-label="Search products"
                className="w-full rounded-full border border-primary px-4 py-2.5 pr-10 text-sm"
              />
              {search ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  <X size={15} />
                </button>
              ) : (
                <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>
          {!search.trim() && type === 'physical' ? (
            <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {categoriesLoading
                ? [0, 1, 2, 3].map((item) => (
                    <div key={item} className="h-64 animate-pulse rounded-2xl bg-black/5" />
                  ))
                : topLevelCategories.map((category) => (
                    <CategoryCard
                      key={category.name}
                      name={category.name}
                      image={category.image || undefined}
                      onClick={() => goCategory(category.name)}
                    />
                  ))}
            </section>
          ) : loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="h-80 animate-pulse rounded-2xl bg-black/5" />
              ))}
            </div>
          ) : visible.length ? (
            <>
              <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {visible.map((product) => {
                  const price = prices(product);
                  const id = String(product._id || product.id || '');
                  const gst = object(product, 'gst');
                  return (
                    <ProductCard
                      key={id}
                      user={user}
                      onLoginRequired={() => setShowLogin(true)}
                      _id={id}
                      image={
                        text(product, 'thumbnail') ||
                        (Array.isArray(product.images) ? String(product.images[0] || '') : '')
                      }
                      badge={badge(product)}
                      title={text(product, 'name')}
                      shortDescription={text(product, 'shortDescription')}
                      originalPrice={price.mrp}
                      salePrice={price.sale}
                      gstType={String(gst.type || 'exclusive')}
                      type={text(product, 'type') || 'physical'}
                      rating={Number(product.rating || 0)}
                      reviewsCount={Number(product.reviewsCount || 0)}
                      hasVariants={product.hasVariants === true}
                      variants={product.variants}
                      stock={Number(product.stock || 0)}
                      sku={text(product, 'sku')}
                      onBook={() => router.push(`/product/${text(product, 'slug')}/`)}
                    />
                  );
                })}
              </section>
              <Pagination current={current} total={totalPages} onChange={setPage} />
            </>
          ) : (
            <p className="py-20 text-center text-sm text-black/45">No products found.</p>
          )}
        </div>
      </main>
      <LoginRequiredModal
        isOpen={showLogin}
        onClose={() => setShowLogin(false)}
        title="Login Required"
        message="Please login to add items to your cart and continue shopping."
        redirectTo="/login/"
      />
    </>
  );
}
