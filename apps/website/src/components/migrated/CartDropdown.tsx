'use client';

import { useCartStore, type CartItem } from '../../store/useCartStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useGuestCartStore } from '../../store/useGuestCartStore';
import { useGuestCartQuote, type GuestCartItem } from '../../hooks/useGuestCartQuote';
import { CHECKOUT_OTP_ENABLED } from '../../config/features';
import { useCurrency } from '../../hooks/useCurrency';
import Link from 'next/link';
import { ShoppingCart, X } from 'lucide-react';

type Props = { onClose?: () => void; wrapRef?: React.RefObject<HTMLDivElement | null> };
type LineItem = (CartItem | GuestCartItem) & Record<string, unknown>;
const value = (item: LineItem, key: string): unknown => item[key];
const stringValue = (item: LineItem, key: string): string =>
  typeof value(item, key) === 'string' ? (value(item, key) as string) : '';
const amount = (item: LineItem, key: string): number =>
  typeof value(item, key) === 'number' ? (value(item, key) as number) : 0;

export default function CartDropdown({ onClose }: Props): React.JSX.Element {
  const { convert } = useCurrency();
  const { cart: accountCart, removeFromCart, loading: accountLoading } = useCartStore();
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const initialized = useAuthStore((state) => state.authInitialized);
  const guestMode = CHECKOUT_OTP_ENABLED && initialized && !authenticated;
  const quote = useGuestCartQuote(guestMode);
  const cart = guestMode ? quote.cart : Array.isArray(accountCart) ? null : accountCart;
  const loading = guestMode ? quote.loading : accountLoading || (CHECKOUT_OTP_ENABLED && !initialized);
  const items = (cart?.items || []) as LineItem[];
  const hasPhysical = items.some((item) => value(item, 'productType') === 'physical');
  const subtotal =
    typeof cart?.subTotal === 'number'
      ? cart.subTotal
      : items.reduce(
          (sum, item) =>
            sum + (amount(item, 'total') || amount(item, 'price') * (amount(item, 'quantity') || 1)),
          0,
        );
  const shipping = typeof cart?.shipping === 'number' ? cart.shipping : hasPhysical ? 500 : 0;
  const tax = typeof cart?.tax === 'number' ? cart.tax : 0;
  const total = typeof cart?.totalAmount === 'number' ? cart.totalAmount : subtotal + shipping;
  const remove = (item: LineItem) => {
    const product = stringValue(item, 'product');
    const variant = stringValue(item, 'variantId') || null;
    if (guestMode) useGuestCartStore.getState().removeItem(product, variant);
    else void removeFromCart(product, variant);
  };
  return (
    <div className="absolute right-0 top-full z-50 mt-3 flex max-h-[45rem] w-80 flex-col overflow-hidden rounded-2xl border border-black/8 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-black/8 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingCart size={15} className="text-primary" />
          <h2 className="text-sm font-bold text-primary">My Cart</h2>
        </div>
        {items.length ? (
          <span className="rounded-full bg-secondary/50 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
            {items.reduce((sum, item) => sum + amount(item, 'quantity'), 0)} items
          </span>
        ) : null}
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto bg-secondary/10 px-4 py-3">
        {loading ? (
          <div className="flex justify-center py-10">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
          </div>
        ) : guestMode && quote.error ? (
          <div className="p-4 text-center text-sm text-red-600">
            {quote.error}
            <Link href="/cart" onClick={onClose} className="mt-2 block text-primary">
              View Cart
            </Link>
          </div>
        ) : !items.length ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-black/40">
            <ShoppingCart size={24} className="text-primary/30" />
            Your cart is empty
          </div>
        ) : (
          items.map((item) => {
            const name = stringValue(item, 'name') || 'Product';
            const image = stringValue(item, 'thumbnail');
            return (
              <div
                key={`${stringValue(item, 'product')}-${stringValue(item, 'variantId')}`}
                className="flex items-center gap-3 rounded-xl border border-black/8 bg-white p-2.5"
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-secondary/20">
                  {image ? (
                    <img src={image} alt={name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <ShoppingCart size={14} className="text-primary/20" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-xs font-semibold text-primary">{name}</p>
                  <p className="text-[11px] text-black/40">Qty: {amount(item, 'quantity')}</p>
                  <p className="text-xs font-bold text-primary">
                    {convert(amount(item, 'total') || amount(item, 'price') * amount(item, 'quantity'))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => remove(item)}
                  aria-label={`Remove ${name}`}
                  className="p-1.5 text-black/20 hover:text-red-500"
                >
                  <X size={12} />
                </button>
              </div>
            );
          })
        )}
      </div>
      {items.length ? (
        <div className="space-y-3 border-t border-black/8 bg-white p-4">
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-black/40">Subtotal</span>
              <b className="text-primary">{convert(subtotal)}</b>
            </div>
            <div className="flex justify-between">
              <span className="text-black/40">Shipping</span>
              <b className="text-primary">
                {hasPhysical ? 'Calculated at checkout' : shipping ? convert(shipping) : 'Free'}
              </b>
            </div>
            {tax > 0 ? (
              <div className="flex justify-between">
                <span className="text-black/40">GST</span>
                <b className="text-primary">{convert(tax)}</b>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-dashed pt-2 text-sm font-bold text-primary">
              <span>Total</span>
              <span>{hasPhysical ? '—' : convert(total)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Link
              href="/cart"
              onClick={onClose}
              className="flex-1 rounded-xl border-2 border-primary/30 py-2.5 text-center text-xs font-semibold text-primary"
            >
              View Cart
            </Link>
            <Link
              href={guestMode ? '/cart' : '/checkout'}
              onClick={onClose}
              className="flex-1 rounded-xl bg-primary py-2.5 text-center text-xs font-bold text-white"
            >
              Checkout
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
