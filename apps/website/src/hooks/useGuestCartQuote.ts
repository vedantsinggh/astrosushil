import { useEffect, useState } from 'react';
import { useGuestCartStore } from '../store/useGuestCartStore';
import { quoteGuestCart } from '../utils/checkout-api';
import { paiseToRupees } from '../utils/money';
import { CHECKOUT_OTP_ENABLED } from '../config/features';
import type { GuestCartItem as StoreGuestCartItem } from '../store/useGuestCartStore';
import type { CartItemView, CartView } from '../types/commerce';

type GuestSource = { productId?: unknown; variantId?: unknown };
export type GuestCartItem = CartItemView & {
  guestSource?: GuestSource;
  canonicalProductId?: string | null;
  canonicalVariantId?: string | null;
};
export type GuestCartQuote = Omit<CartView, 'items'> & { items: GuestCartItem[] };
type QuoteResult = {
  source: readonly StoreGuestCartItem[];
  retry: number;
  cart: GuestCartQuote | null;
  error: string | null;
};

function normalizeQuote(data: { items: readonly unknown[]; [key: string]: unknown }): GuestCartQuote {
  const cart: GuestCartQuote = { ...data, items: [] };
  if (cart.subTotal !== undefined) cart.subTotal = paiseToRupees(Number(cart.subTotal)) ?? undefined;
  if (cart.discount !== undefined) cart.discount = paiseToRupees(Number(cart.discount)) ?? undefined;
  if (cart.shipping !== undefined) cart.shipping = paiseToRupees(Number(cart.shipping)) ?? undefined;
  if (cart.tax !== undefined) cart.tax = paiseToRupees(Number(cart.tax)) ?? undefined;
  if (cart.taxIncluded !== undefined) cart.taxIncluded = paiseToRupees(Number(cart.taxIncluded)) ?? undefined;
  if (cart.totalAmount !== undefined) cart.totalAmount = paiseToRupees(Number(cart.totalAmount)) ?? undefined;
  cart.items = data.items.map((value): GuestCartItem => {
    if (!value || typeof value !== 'object') throw new Error('Invalid guest cart item');
    const item = value as GuestCartItem;
    const source = item.guestSource;
    if (!source || typeof source.productId !== 'string' || typeof item.product !== 'string')
      throw new Error('Invalid guest cart mapping');
    const normalized: GuestCartItem = {
      ...item,
      canonicalProductId: item.product,
      canonicalVariantId: item.variantId,
      product: source.productId,
      variantId: source.variantId ?? null,
    };
    if (normalized.price !== undefined && normalized.price !== null)
      normalized.price = paiseToRupees(Number(normalized.price)) ?? undefined;
    if (normalized.mrp !== undefined && normalized.mrp !== null)
      normalized.mrp = paiseToRupees(Number(normalized.mrp)) ?? undefined;
    if (normalized.total !== undefined && normalized.total !== null)
      normalized.total = paiseToRupees(Number(normalized.total)) ?? undefined;
    if (normalized.discount !== undefined && normalized.discount !== null)
      normalized.discount = paiseToRupees(Number(normalized.discount)) ?? undefined;
    if (normalized.taxAmount !== undefined && normalized.taxAmount !== null)
      normalized.taxAmount = paiseToRupees(Number(normalized.taxAmount)) ?? undefined;
    return normalized;
  });
  return cart;
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const data = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })
      .response?.data;
    if (typeof data?.error?.message === 'string') return data.error.message;
    if (typeof data?.message === 'string') return data.message;
  }
  return 'Unable to calculate cart. Please try again.';
}

export function useGuestCartQuote(enabled = true) {
  const items = useGuestCartStore((state) => state.items);
  const active = CHECKOUT_OTP_ENABLED && enabled;
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!active || !items.length) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await quoteGuestCart(items);
        if (!cancelled) setResult({ source: items, retry, cart: normalizeQuote(data), error: null });
      } catch (error) {
        if (!cancelled) setResult({ source: items, retry, cart: null, error: errorMessage(error) });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, items, retry]);

  const current = Boolean(active && result?.source === items && result.retry === retry);
  return {
    cart: current ? result?.cart || null : null,
    loading: Boolean(active && items.length > 0 && !current),
    error: current ? result?.error || null : null,
    ready: Boolean(current && result?.cart),
    refresh: () => setRetry((value) => value + 1),
  };
}
