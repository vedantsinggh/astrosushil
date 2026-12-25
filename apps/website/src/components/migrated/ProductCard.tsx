'use client';

import { useMemo, useState, type MouseEvent, type SyntheticEvent } from 'react';
import { motion } from 'framer-motion';
import { Check, Download, Heart, Minus, Package, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { CHECKOUT_OTP_ENABLED } from '../../config/features';
import { useCartStore } from '../../store/useCartStore';
import { useGuestCartStore } from '../../store/useGuestCartStore';
import { useWishlistStore } from '../../store/useWishlistStore';
import { useCurrency } from '../../hooks/useCurrency';
import { isProductOutOfStock, isVariantOutOfStock, type StockVariant } from '../../utils/stock';
import type { AuthUser } from '../../store/useAuthStore';

type Variant = StockVariant &
  Record<string, unknown> & {
    _id?: string;
    id?: string;
    name?: string;
    value?: string;
    price?: number;
    mrp?: number;
  };
type Props = {
  user?: AuthUser | null;
  onLoginRequired?: () => void;
  _id: string;
  image?: string;
  badge?: string;
  title?: string;
  shortDescription?: string;
  originalPrice?: number | string;
  salePrice?: number | string;
  gstType?: string;
  type?: string;
  rating?: number;
  reviewsCount?: number;
  onBook?: () => void;
  variants?: Variant[];
  hasVariants?: boolean;
  soldByRatti?: boolean;
  stock?: number;
  sku?: string;
};
const idOf = (variant: Variant | null): string | undefined =>
  variant ? String(variant._id || variant.id || '') || undefined : undefined;

export default function ProductCard({
  user,
  onLoginRequired,
  _id,
  image,
  badge,
  title = 'Product Title',
  originalPrice,
  salePrice,
  gstType = 'exclusive',
  type = 'physical',
  rating = 0,
  reviewsCount = 0,
  onBook,
  variants = [],
  hasVariants = false,
  soldByRatti = false,
  stock = 0,
  sku,
}: Props): React.JSX.Element {
  const router = useRouter();
  const { convert } = useCurrency();
  const { addToCart, incrementQuantity, decrementQuantity } = useCartStore();
  const { toggleWishlist, isWishlisted } = useWishlistStore();
  const safeVariants = useMemo(() => variants.filter(Boolean), [variants]);
  const [selected, setSelected] = useState<Variant | null>(hasVariants ? safeVariants[0] || null : null);
  const [added, setAdded] = useState(false);
  const [wishLoading, setWishLoading] = useState(false);
  const variantId = idOf(selected);
  const inCart = useCartStore((state) => state.isInCart(_id));
  const quantity = useCartStore((state) => state.getProductQuantity(_id));
  const wished = useWishlistStore((state) => state.isWishlisted(_id));
  const outOfStock =
    type === 'physical' && (hasVariants ? isVariantOutOfStock(selected) : isProductOutOfStock({ stock }));
  const needsSelection = Boolean(soldByRatti || selected?.subVariants?.length);
  const price = selected?.price ?? (typeof salePrice === 'string' ? Number(salePrice) : salePrice);
  const mrp = selected?.mrp ?? (typeof originalPrice === 'string' ? Number(originalPrice) : originalPrice);
  const displayPrice = convert(price);
  const displayMrp = mrp && mrp !== price ? convert(mrp) : null;
  const stop = (event: MouseEvent) => event.stopPropagation();
  const addGuest = () => {
    const result = useGuestCartStore
      .getState()
      .addItem({ productId: _id, variantId: variantId || null, quantity: 1 });
    if (result.success) toast.success('Added to cart');
    else toast.error(result.error || 'Unable to add product');
  };
  const add = async () => {
    if (outOfStock) return;
    if (needsSelection) {
      toast('Select options to continue');
      onBook?.();
      return;
    }
    if (!user && CHECKOUT_OTP_ENABLED) {
      addGuest();
      return;
    }
    if (!user) {
      onLoginRequired?.();
      return;
    }
    if (!inCart) {
      await addToCart({ productId: _id, variantId, quantity: 1 });
      setAdded(true);
      setTimeout(() => setAdded(false), 1800);
    }
  };
  const buy = async () => {
    if (outOfStock) return;
    if (needsSelection) {
      toast('Select options to continue');
      onBook?.();
      return;
    }
    if (!user && CHECKOUT_OTP_ENABLED) {
      const store = useGuestCartStore.getState();
      if (
        !store.items.some(
          (item) => item.productId === _id && (item.variantId || null) === (variantId || null),
        )
      )
        addGuest();
      router.push('/cart/');
      return;
    }
    if (!user) {
      onLoginRequired?.();
      return;
    }
    if (!inCart) await addToCart({ productId: _id, variantId, quantity: 1 });
    router.push('/checkout/');
  };
  const wishlist = async (event: MouseEvent) => {
    stop(event);
    if (!user) {
      onLoginRequired?.();
      return;
    }
    setWishLoading(true);
    const result = await toggleWishlist({ _id }, 'Product');
    if (result === true) toast.success('Added to wishlist');
    if (result === false) toast.success('Removed from wishlist');
    setWishLoading(false);
  };
  const imageError = (event: SyntheticEvent<HTMLImageElement>) => {
    event.currentTarget.src = '/Image/placeholder.png';
  };
  return (
    <div
      onClick={onBook}
      className="group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-black/8 bg-white shadow-sm transition-all hover:border-primary/20 hover:shadow-lg"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-white">
        {image ? (
          <img
            src={image}
            alt={title}
            loading="lazy"
            onError={imageError}
            className="h-full w-full rounded-br-[5rem] object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Package size={36} className="text-primary/20" />
          </div>
        )}
        <button
          type="button"
          onClick={wishlist}
          disabled={wishLoading}
          aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'}
          className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow"
        >
          <Heart size={15} className={wished ? 'fill-red-500 text-red-500' : 'text-black/35'} />
        </button>
        <div className="absolute left-2.5 top-2.5 flex flex-col gap-1.5">
          {badge ? (
            <span className="rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-medium">{badge}</span>
          ) : null}
          {outOfStock ? (
            <span className="rounded-full bg-red-500 px-2.5 py-0.5 text-[10px] text-white">Out of Stock</span>
          ) : null}
        </div>
        <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] text-white">
          {type === 'digital' ? <Download size={10} /> : <Package size={10} />}
          {type === 'digital' ? 'Digital' : 'Physical'}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="line-clamp-2 text-sm leading-snug text-primary">{title}</h3>
        {sku ? <p className="-mt-2 text-[10.5px] text-black/35">SKU: {sku}</p> : null}
        {hasVariants && safeVariants.length ? (
          <div className="flex flex-wrap gap-1.5">
            {safeVariants.map((variant) => (
              <button
                type="button"
                key={idOf(variant)}
                disabled={isVariantOutOfStock(variant)}
                onClick={(event) => {
                  stop(event);
                  setSelected(variant);
                }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${selected === variant ? 'border-primary bg-primary text-white' : 'border-black/12 text-black/55'}`}
              >
                {variant.value || variant.name || 'Option'}
              </button>
            ))}
          </div>
        ) : null}
        <div>
          <div className="flex items-baseline gap-2">
            {displayMrp ? <span className="text-sm text-black/50 line-through">{displayMrp}</span> : null}
            {displayPrice ? (
              <span className="text-base font-semibold text-primary">{displayPrice}</span>
            ) : (
              <span className="text-xs text-black/30">Price on selection</span>
            )}
          </div>
          {displayPrice || displayMrp ? (
            <span className="text-[10.5px] text-black/35">
              {gstType === 'inclusive' ? 'Inclusive of GST' : 'Exclusive of GST'}
            </span>
          ) : null}
        </div>
        <div className="mt-auto flex gap-2">
          {inCart ? (
            <motion.div className="flex flex-1 items-center justify-between rounded-full border-2 border-primary bg-secondary">
              <button
                type="button"
                onClick={(event) => {
                  stop(event);
                  void decrementQuantity(_id, variantId);
                }}
                className="m-1 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white"
              >
                <Minus size={18} />
              </button>
              <span className="text-sm font-bold text-primary">{quantity}</span>
              <button
                type="button"
                onClick={(event) => {
                  stop(event);
                  void incrementQuantity(_id, variantId);
                }}
                className="m-1 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white"
              >
                <Plus size={18} />
              </button>
            </motion.div>
          ) : (
            <button
              type="button"
              disabled={outOfStock}
              onClick={(event) => {
                stop(event);
                void add();
              }}
              className="flex-1 rounded-md bg-primary py-3 text-sm font-medium text-white disabled:opacity-40"
            >
              {added ? (
                <>
                  <Check size={12} className="mr-1 inline" />
                  Added
                </>
              ) : outOfStock ? (
                'Out of Stock'
              ) : (
                'Add to Cart'
              )}
            </button>
          )}
          {!outOfStock || inCart ? (
            <button
              type="button"
              onClick={(event) => {
                stop(event);
                void buy();
              }}
              className="flex-1 rounded-md bg-primary py-3 text-sm font-medium text-white"
            >
              Buy Now
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
