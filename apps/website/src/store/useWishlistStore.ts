import { create } from 'zustand';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

export type WishlistProduct = {
  id?: string;
  _id?: string;
  product?: string | { id?: string; _id?: string };
  [key: string]: unknown;
};
type WishlistState = {
  wishlist: WishlistProduct[];
  loading: boolean;
  _headers: () => Record<string, string>;
  getWishlist: () => Promise<void>;
  toggleWishlist: (product: WishlistProduct, type?: string) => Promise<boolean | null>;
  isWishlisted: (productId: string) => boolean;
  removeFromWishlist: (productId: string, type?: string) => Promise<void>;
  clearWishlist: () => Promise<void>;
  checkWishlistStatus: (productId: string) => Promise<boolean>;
};
const WISHLIST_URL = `${API_BASE_URL}/wishlist`;

function payloadProducts(data: unknown): WishlistProduct[] {
  if (!data || typeof data !== 'object') return [];
  const body = data as { products?: unknown; items?: unknown };
  const list = Array.isArray(body.products) ? body.products : body.items;
  return Array.isArray(list)
    ? list.filter((item): item is WishlistProduct => Boolean(item && typeof item === 'object'))
    : [];
}

export const useWishlistStore = create<WishlistState>((set, get) => ({
  wishlist: [],
  loading: false,
  _headers: () => ({}),
  getWishlist: async () => {
    set({ loading: true });
    try {
      const response = await axios.get(WISHLIST_URL, { headers: get()._headers() });
      set({ wishlist: payloadProducts(response.data?.data) });
    } catch (error) {
      console.error('getWishlist error:', error);
    } finally {
      set({ loading: false });
    }
  },
  toggleWishlist: async (product, type = 'Product') => {
    set({ loading: true });
    try {
      const response = await axios.post(
        `${WISHLIST_URL}/toggle`,
        { productId: product._id ?? product.id, type },
        { headers: get()._headers() },
      );
      const payload = (response.data?.data ?? response.data ?? {}) as {
        products?: unknown;
        inWishlist?: unknown;
      };
      set({ wishlist: payloadProducts(payload) });
      return typeof payload.inWishlist === 'boolean' ? payload.inWishlist : null;
    } catch (error) {
      console.error('toggleWishlist error:', error);
      return null;
    } finally {
      set({ loading: false });
    }
  },
  isWishlisted: (productId) =>
    get().wishlist.some((item) => {
      const value = typeof item.product === 'object' ? (item.product?._id ?? item.product?.id) : item.product;
      return String(value ?? '') === String(productId);
    }),
  removeFromWishlist: async (productId, type = 'Product') => {
    set({ loading: true });
    try {
      const response = await axios.post(
        `${WISHLIST_URL}/remove`,
        { productId, type },
        { headers: get()._headers() },
      );
      set({ wishlist: payloadProducts(response.data?.data ?? response.data) });
    } catch (error) {
      console.error('removeFromWishlist error:', error);
    } finally {
      set({ loading: false });
    }
  },
  clearWishlist: async () => {
    set({ loading: true });
    try {
      await axios.delete(`${WISHLIST_URL}/clear`, { headers: get()._headers() });
      set({ wishlist: [] });
    } catch (error) {
      console.error('clearWishlist error:', error);
    } finally {
      set({ loading: false });
    }
  },
  checkWishlistStatus: async (productId) => get().isWishlisted(productId),
}));
