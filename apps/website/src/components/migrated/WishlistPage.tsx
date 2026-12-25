'use client';

import { useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Heart, PackageOpen, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/useAuthStore';
import { useCartStore } from '../../store/useCartStore';
import { useWishlistStore, type WishlistProduct } from '../../store/useWishlistStore';
import { paiseToRupees } from '../../utils/money';

type Product = Record<string, unknown> & {
  id?: string;
  _id?: string;
  slug?: string;
  variants?: Product[];
  images?: string[];
};
type WishlistItem = WishlistProduct & { product?: string | Product };
const ITEMS_PER_PAGE = 8;

const asProduct = (value: unknown): Product => (value && typeof value === 'object' ? (value as Product) : {});
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const numberValue = (value: unknown): number | null =>
  typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : null;

function WishlistCard({
  item,
  onRemove,
}: {
  item: WishlistItem;
  onRemove: (id: string) => Promise<boolean>;
}) {
  const router = useRouter();
  const { addToCart, isInCart } = useCartStore();
  const [removing, setRemoving] = useState(false);
  const [adding, setAdding] = useState(false);
  const product = asProduct(item.product);
  const productId = text(
    product.id || product._id || (typeof item.product === 'string' ? item.product : item.id),
  );
  const variant = product.variants?.[0];
  const title = text(product.title || product.name, 'Product');
  const image = text(product.thumbnail || product.images?.[0]) || null;
  const rawPrice = product.hasVariants ? variant?.price : (product.price ?? product.salePrice);
  const rawMrp = product.hasVariants
    ? variant?.mrp !== variant?.price
      ? variant?.mrp
      : null
    : ((product.mrp !== product.price ? product.mrp : null) ?? product.originalPrice);
  const salePrice = paiseToRupees(numberValue(rawPrice));
  const originalPrice = paiseToRupees(numberValue(rawMrp));
  const inCart = isInCart(productId);
  const variantId = text(variant?.id || variant?._id) || undefined;

  const add = async () => {
    if (inCart) {
      router.push('/cart');
      return;
    }
    setAdding(true);
    await addToCart({ productId, variantId, quantity: 1 });
    setAdding(false);
  };
  const buy = async () => {
    if (!inCart) await addToCart({ productId, variantId, quantity: 1 });
    router.push('/checkout');
  };
  const remove = async () => {
    setRemoving(true);
    if (!(await onRemove(productId))) setRemoving(false);
  };
  const onImageError = (event: SyntheticEvent<HTMLImageElement>) => {
    event.currentTarget.src = '/Image/placeholder.png';
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: removing ? 0 : 1, scale: removing ? 0.9 : 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm transition-all hover:border-primary/20 hover:shadow-md"
    >
      <div className="relative aspect-[4/3] shrink-0 overflow-hidden bg-secondary/20">
        {image ? (
          <img
            src={image}
            alt={title}
            loading="lazy"
            onError={onImageError}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <PackageOpen size={36} className="text-primary/20" />
          </div>
        )}
        <button
          type="button"
          onClick={remove}
          disabled={removing}
          aria-label={`Remove ${title} from wishlist`}
          className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow disabled:opacity-50"
        >
          <Trash2 size={13} className="text-red-400" />
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        {originalPrice && originalPrice !== salePrice ? (
          <span className="self-start rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-white">
            Sale
          </span>
        ) : null}
        <h3
          onClick={() => router.push(`/product/${text(product.slug) || productId}`)}
          className="cursor-pointer font-heading text-sm leading-snug text-primary"
        >
          {title}
        </h3>
        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            {originalPrice && originalPrice !== salePrice ? (
              <span className="text-xs text-black/35 line-through">
                ₹{Number(originalPrice).toLocaleString('en-IN')}
              </span>
            ) : null}
            {salePrice ? (
              <span className="font-heading text-base text-primary">
                ₹{Number(salePrice).toLocaleString('en-IN')}
              </span>
            ) : (
              <span className="text-xs text-black/30">View for price</span>
            )}
          </div>
          {salePrice ? (
            <span className="text-[10.5px] text-black/35">
              {text(asProduct(product.gst).type, 'exclusive') === 'inclusive'
                ? 'Inclusive of GST'
                : 'Exclusive of GST'}
            </span>
          ) : null}
        </div>
        <div className="mt-auto flex gap-2">
          <button
            type="button"
            onClick={add}
            disabled={adding}
            className="h-9 flex-1 rounded-xl bg-primary text-sm font-medium text-white disabled:opacity-60"
          >
            {inCart ? 'View Cart' : adding ? 'Adding…' : 'Add to Cart'}
          </button>
          <button
            type="button"
            onClick={buy}
            className="h-9 flex-1 rounded-xl bg-primary text-sm font-medium text-white"
          >
            Buy Now
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function Pagination({
  current,
  total,
  onChange,
}: {
  current: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (total <= 1) return null;
  return (
    <div className="mt-10 flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => onChange(Math.max(1, current - 1))}
        disabled={current === 1}
        className="px-3 py-1 text-xs disabled:opacity-40"
      >
        Prev
      </button>
      {Array.from({ length: total }, (_, index) => index + 1).map((page) => (
        <button
          type="button"
          key={page}
          onClick={() => onChange(page)}
          className={`h-8 w-8 rounded-full text-xs ${page === current ? 'bg-primary text-white' : 'border border-secondary text-primary'}`}
        >
          {page}
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange(Math.min(total, current + 1))}
        disabled={current === total}
        className="px-3 py-1 text-xs disabled:opacity-40"
      >
        Next
      </button>
    </div>
  );
}

export default function WishlistPage(): React.JSX.Element {
  const { wishlist, loading, getWishlist, toggleWishlist } = useWishlistStore();
  const { user } = useAuthStore();
  const router = useRouter();
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (user) void getWishlist();
  }, [getWishlist, user]);
  const items = wishlist as WishlistItem[];
  const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
  const pageItems = useMemo(
    () => items.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE),
    [items, page],
  );
  const remove = async (productId: string): Promise<boolean> => {
    const result = await toggleWishlist({ id: productId }, 'Product');
    if (result !== false) {
      toast.error('Could not remove from wishlist. Please try again.');
      return false;
    }
    toast.success('Removed from wishlist');
    if (page > Math.max(1, Math.ceil((items.length - 1) / ITEMS_PER_PAGE))) setPage(page - 1);
    return true;
  };
  if (!user)
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4">
        <Heart size={48} className="text-primary/20" />
        <h2 className="font-heading text-2xl text-primary">Your Wishlist</h2>
        <p className="text-center text-sm text-black/50">Please login to view your wishlist</p>
        <button
          type="button"
          onClick={() => router.push('/register')}
          className="rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold text-white"
        >
          Login
        </button>
      </div>
    );
  return (
    <div className="mx-auto min-h-screen max-w-full">
      {loading && !items.length ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="aspect-[3/4] animate-pulse rounded-2xl bg-secondary/30" />
          ))}
        </div>
      ) : null}
      {!loading && !items.length ? (
        <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
          <Heart size={56} className="text-primary/15" />
          <h3 className="text-xl font-bold text-primary">Your wishlist is empty</h3>
          <p className="max-w-xs text-sm text-black/40">
            Save products you love and come back to them anytime
          </p>
          <button
            type="button"
            onClick={() => router.push('/products')}
            className="mt-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold text-white"
          >
            Explore Products
          </button>
        </div>
      ) : null}
      {items.length ? (
        <>
          <AnimatePresence mode="popLayout">
            <motion.div layout className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {pageItems.map((item) => (
                <WishlistCard key={text(item.id || item._id || item.product)} item={item} onRemove={remove} />
              ))}
            </motion.div>
          </AnimatePresence>
          <Pagination current={page} total={totalPages} onChange={setPage} />
        </>
      ) : null}
    </div>
  );
}
