import axios from 'axios';
import { create } from 'zustand';
import { API_BASE_URL as BASE_URL } from '../config/api';
import { extractErrorMessage, showError, showSuccess } from '../utils/toast';
import { paiseToRupees as toRupees } from '../utils/money';
import type { CartItemView, CartView } from '../types/commerce';

type JsonRecord = Record<string, unknown>;
export type CartItem = Omit<CartItemView, 'product'> & { productId?: string; product?: string | JsonRecord };
export type CartData = Omit<CartView, 'items'> & { items: CartItem[] };
export interface Coupon extends JsonRecord {
  code: string;
  discount: number;
  type: string;
  maxDiscount: number | null;
}
interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
interface CartState {
  cart: CartData;
  user: JsonRecord | null;
  loading: boolean;
  error: string | null;
  appliedCoupon: Coupon | null;
  couponLoading: boolean;
  couponError: string | null;
  fetchShippingQuote: (addressId: string, signal?: AbortSignal) => Promise<CartData>;
  getCartItems: () => Promise<ActionResult>;
  applyCoupon: (code: string) => Promise<ActionResult<Coupon>>;
  removeCoupon: () => Promise<void>;
  addToCart: (product: {
    productId?: string;
    variantId?: string | null;
    quantity?: number;
  }) => Promise<ActionResult>;
  removeFromCart: (productId: string, variantId?: string | null) => Promise<ActionResult>;
  updateQuantity: (
    productId: string,
    variantId: string | null | undefined,
    quantity: number,
  ) => Promise<ActionResult>;
  incrementQuantity: (productId: string, variantId?: string | null) => Promise<ActionResult | undefined>;
  decrementQuantity: (productId: string, variantId?: string | null) => Promise<ActionResult | undefined>;
  clearCart: () => void;
  getCartItemCount: () => number;
  getCartTotal: () => number;
  isInCart: (productId: string) => boolean;
  getProductQuantity: (productId: string) => number;
  clearError: () => void;
}
const CART_URL = `${BASE_URL}/cart`;
const headers = () => ({ withCredentials: true as const });
const normalizeCart = (data: unknown): CartData => {
  const source = data && typeof data === 'object' ? (data as JsonRecord) : {};
  const cart: CartData = { ...source, items: [] };
  if (source.subTotal !== undefined) cart.subTotal = toRupees(Number(source.subTotal)) ?? undefined;
  if (source.discount !== undefined) cart.discount = toRupees(Number(source.discount)) ?? undefined;
  if (source.shipping !== undefined) cart.shipping = toRupees(Number(source.shipping)) ?? undefined;
  if (source.tax !== undefined) cart.tax = toRupees(Number(source.tax)) ?? undefined;
  if (source.taxIncluded !== undefined) cart.taxIncluded = toRupees(Number(source.taxIncluded)) ?? undefined;
  if (source.totalAmount !== undefined) cart.totalAmount = toRupees(Number(source.totalAmount)) ?? undefined;
  const items = Array.isArray(source.items) ? source.items : [];
  cart.items = items
    .filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const normalized = { ...item } as CartItem;
      if (normalized.price !== undefined) normalized.price = toRupees(Number(normalized.price)) ?? undefined;
      if (normalized.mrp !== undefined) normalized.mrp = toRupees(Number(normalized.mrp)) ?? undefined;
      if (normalized.total !== undefined) normalized.total = toRupees(Number(normalized.total)) ?? undefined;
      if (normalized.discount !== undefined)
        normalized.discount = toRupees(Number(normalized.discount)) ?? undefined;
      if (normalized.taxAmount !== undefined)
        normalized.taxAmount = toRupees(Number(normalized.taxAmount)) ?? undefined;
      return normalized;
    });
  return cart;
};
const findCartLine = (items: CartItem[], productId: string, variantId?: string | null) => {
  const same = items.filter(
    (item) =>
      item.product === productId ||
      (item.product && typeof item.product === 'object' && item.product._id === productId),
  );
  return (
    same.find((item) => String(item.variantId || '') === String(variantId || '')) ||
    (same.length === 1 ? same[0] : undefined)
  );
};

export const useCartStore = create<CartState>((set, get) => ({
  cart: { items: [] },
  user: null,
  loading: false,
  error: null,
  appliedCoupon: null,
  couponLoading: false,
  couponError: null,
  fetchShippingQuote: async (addressId, signal) => {
    const res = await axios.get(CART_URL, { ...headers(), params: { addressId }, signal });
    return normalizeCart(responseData(res.data).data);
  },
  getCartItems: async () => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(CART_URL, headers());
      const data = responseData(res.data).data as JsonRecord;
      const cart = normalizeCart(data);
      const couponCode = typeof data?.couponCode === 'string' ? data.couponCode : null;
      const discount = typeof cart.discount === 'number' ? cart.discount : 0;
      set({
        cart,
        user: (data?.user as JsonRecord) || null,
        appliedCoupon: couponCode
          ? { code: couponCode, discount: data.appliedCoupon ? discount : 0, type: 'FLAT', maxDiscount: null }
          : null,
        ...(couponCode ? { couponError: (responseData(data.couponError).message as string) || null } : {}),
      });
      return { success: true, data: res.data };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch cart items');
      set({ error: message, cart: { items: [] } });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  applyCoupon: async (code) => {
    set({ couponLoading: true, couponError: null });
    try {
      const res = await axios.post(`${CART_URL}/coupon`, { code }, headers());
      const data = responseData(res.data).data;
      const couponData = responseData(data);
      const coupon: Coupon = {
        code: String(couponData.appliedCoupon || couponData.couponCode || code),
        discount: toRupees(Number(couponData.discount ?? responseData(couponData.coupon).discount ?? 0)) ?? 0,
        type: String(responseData(couponData.coupon).type || 'FLAT'),
        maxDiscount:
          typeof responseData(couponData.coupon).maxDiscount === 'number'
            ? (responseData(couponData.coupon).maxDiscount as number)
            : null,
      };
      set({ appliedCoupon: coupon, couponError: null });
      await get().getCartItems();
      return { success: true, data: coupon };
    } catch (error) {
      const message = extractErrorMessage(error, 'Invalid or expired coupon');
      set({ couponError: message, appliedCoupon: null });
      return { success: false, error: message };
    } finally {
      set({ couponLoading: false });
    }
  },
  removeCoupon: async () => {
    try {
      await axios.delete(`${CART_URL}/coupon`, headers());
      set({ appliedCoupon: null, couponError: null });
      await get().getCartItems();
    } catch {
      set({ appliedCoupon: null, couponError: null });
    }
  },
  addToCart: async (product) => {
    try {
      if (!product.productId) throw new Error('Product ID is required');
      const payload: JsonRecord = { productId: product.productId, quantity: product.quantity || 1 };
      if (product.variantId) payload.variantId = product.variantId;
      const res = await axios.post(`${CART_URL}/add`, payload, headers());
      await get().getCartItems();
      showSuccess(res);
      return { success: true, data: res.data };
    } catch (error) {
      showError(error);
      return { success: false, error: extractErrorMessage(error, 'Failed to add item to cart') };
    }
  },
  removeFromCart: async (productId, variantId) => {
    try {
      const res = await axios.delete(`${CART_URL}/remove`, { data: { productId, variantId }, ...headers() });
      await get().getCartItems();
      showSuccess(res);
      return { success: true, data: res.data };
    } catch (error) {
      showError(error);
      return { success: false, error: extractErrorMessage(error, 'Failed to remove item from cart') };
    }
  },
  updateQuantity: async (productId, variantId, quantity) => {
    try {
      const res = await axios.put(`${CART_URL}/update`, { productId, variantId, quantity }, headers());
      await get().getCartItems();
      return { success: true, data: res.data };
    } catch (error) {
      showError(error);
      return { success: false, error: extractErrorMessage(error, 'Failed to update quantity') };
    }
  },
  incrementQuantity: async (productId, variantId) => {
    const item = findCartLine(cartItems(get().cart), productId, variantId);
    return item ? get().updateQuantity(productId, item.variantId ?? variantId, item.quantity + 1) : undefined;
  },
  decrementQuantity: async (productId, variantId) => {
    const item = findCartLine(cartItems(get().cart), productId, variantId);
    if (!item) return undefined;
    const next = item.quantity - 1;
    return next <= 0
      ? get().removeFromCart(productId, item.variantId ?? variantId)
      : get().updateQuantity(productId, item.variantId ?? variantId, next);
  },
  clearCart: () =>
    set({ cart: { items: [] }, user: null, error: null, appliedCoupon: null, couponError: null }),
  getCartItemCount: () => cartItems(get().cart).reduce((total, item) => total + (item.quantity || 0), 0),
  getCartTotal: () =>
    cartItems(get().cart).reduce((total, item) => total + (item.price || 0) * (item.quantity || 0), 0),
  isInCart: (productId) =>
    cartItems(get().cart).some(
      (item) => (typeof item.product === 'object' ? item.product._id : item.product) === productId,
    ),
  getProductQuantity: (productId) =>
    cartItems(get().cart).find(
      (item) => (typeof item.product === 'object' ? item.product._id : item.product) === productId,
    )?.quantity || 0,
  clearError: () => set({ error: null }),
}));
const responseData = (value: unknown): JsonRecord =>
  value && typeof value === 'object' ? (value as JsonRecord) : {};
const cartItems = (cart: CartData): CartItem[] => cart.items;
