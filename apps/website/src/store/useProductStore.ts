import { create } from 'zustand';
import axios from 'axios';
import { showError, extractErrorMessage } from '../utils/toast';
import { API_BASE_URL } from '../config/api';

export type ProductVariant = {
  id?: string;
  _id?: string;
  variantId?: string;
  mrp?: number;
  price?: number;
  priceWithGst?: number;
  [key: string]: unknown;
};
export type ProductRecord = {
  id?: string;
  _id?: string;
  isPublished?: boolean;
  isAvailable?: boolean;
  mrp?: number;
  price?: number;
  priceWithGst?: number;
  variants?: ProductVariant[];
  images?: unknown[];
  [key: string]: unknown;
};
type ProductParams = Record<string, string | number | boolean | undefined>;
type ProductResult = {
  success: boolean;
  data?: ProductRecord[] | ProductRecord | null;
  meta?: Record<string, unknown>;
  error?: string | null;
};
type ProductState = {
  products: ProductRecord[];
  product: ProductRecord | null;
  loading: boolean;
  error: string | null;
  total: number;
  page: number;
  limit: number;
  facets: unknown;
  getProducts: (params?: ProductParams) => Promise<ProductResult>;
  getProductById: (id: string) => Promise<ProductResult>;
  getProductBySlug: (slug: string) => Promise<ProductResult>;
  clearProduct: () => void;
};
const PRODUCT_URL = `${API_BASE_URL}/products`;
const API_MAX_LIMIT = 50;
const MAX_PAGES = 40;
let latestProductsRequestId = 0;
function normalizeVariant(value: unknown): ProductVariant {
  const variant = (value && typeof value === 'object' ? value : {}) as ProductVariant;
  return {
    ...variant,
    _id: variant._id ?? variant.variantId ?? variant.id,
    mrp: variant.mrp != null ? Number(variant.mrp) / 100 : 0,
    price: variant.price != null ? Number(variant.price) / 100 : 0,
    priceWithGst:
      variant.priceWithGst != null
        ? Number(variant.priceWithGst) / 100
        : variant.price != null
          ? Number(variant.price) / 100
          : 0,
  };
}
function normalizeProduct(value: unknown): ProductRecord {
  const product = (value && typeof value === 'object' ? value : {}) as ProductRecord;
  return {
    ...product,
    _id: product._id ?? product.id,
    isPublished: product.isPublished ?? product.isAvailable ?? true,
    mrp: product.mrp != null ? Number(product.mrp) / 100 : 0,
    price: product.price != null ? Number(product.price) / 100 : 0,
    priceWithGst:
      product.priceWithGst != null
        ? Number(product.priceWithGst) / 100
        : product.price != null
          ? Number(product.price) / 100
          : 0,
    variants: Array.isArray(product.variants) ? product.variants.map(normalizeVariant) : [],
  };
}
function extractList(response: unknown): unknown[] {
  const raw = (response as { data?: { data?: unknown } }).data?.data;
  return Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === 'object' &&
        Array.isArray((raw as { products?: unknown[]; items?: unknown[] }).products)
      ? (raw as { products: unknown[] }).products
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
        ? (raw as { items: unknown[] }).items
        : [];
}

export const useProductStore = create<ProductState>((set) => ({
  products: [],
  product: null,
  loading: false,
  error: null,
  total: 0,
  page: 1,
  limit: 10,
  facets: null,
  getProducts: async (params = {}) => {
    const requestId = ++latestProductsRequestId;
    try {
      set({ loading: true, error: null });
      const fetchPage = (pageParams: ProductParams) =>
        axios.get(PRODUCT_URL, { params: pageParams, withCredentials: true });
      const wantsMore = Number(params.limit) > API_MAX_LIMIT;
      const firstParams = wantsMore ? { ...params, limit: API_MAX_LIMIT, page: 1 } : params;
      const first = await fetchPage(firstParams);
      const envelope = first.data as { meta?: Record<string, unknown>; data?: unknown };
      const raw = envelope.data;
      const pagination = ((raw &&
        typeof raw === 'object' &&
        (raw as { pagination?: Record<string, unknown> }).pagination) ||
        {}) as Record<string, unknown>;
      let rawList = extractList(first);
      const wanted = Math.min(
        Number(params.limit) || API_MAX_LIMIT,
        Number(pagination.total ?? params.limit ?? API_MAX_LIMIT),
      );
      let nextPage = 2;
      while (
        wantsMore &&
        Boolean(pagination.hasMore) &&
        rawList.length < wanted &&
        nextPage <= MAX_PAGES &&
        requestId === latestProductsRequestId
      ) {
        const more = extractList(await fetchPage({ ...firstParams, page: nextPage }));
        if (!more.length) break;
        rawList = rawList.concat(more);
        nextPage += 1;
      }
      const list = rawList.map(normalizeProduct);
      const meta = envelope.meta || {};
      if (requestId === latestProductsRequestId)
        set({
          products: list,
          total: Number(pagination.total ?? (raw as { total?: unknown })?.total ?? meta.total ?? list.length),
          page: wantsMore
            ? 1
            : Number(pagination.page ?? (raw as { page?: unknown })?.page ?? meta.page ?? 1),
          limit: wantsMore
            ? list.length
            : Number(
                pagination.limit ?? (raw as { limit?: unknown })?.limit ?? meta.limit ?? params.limit ?? 10,
              ),
          facets: meta.facets ?? null,
        });
      return { success: true, data: list, meta };
    } catch (error) {
      if (requestId !== latestProductsRequestId) return { success: false, error: null };
      const message = extractErrorMessage(error, 'Failed to fetch products');
      showError(error);
      set({ error: message, products: [], total: 0, facets: null });
      return { success: false, error: message };
    } finally {
      if (requestId === latestProductsRequestId) set({ loading: false });
    }
  },
  getProductById: async (id) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${PRODUCT_URL}/${id}`, { withCredentials: true });
      const item = normalizeProduct(response.data?.data?.product || response.data?.data || null);
      set({ product: item });
      return { success: true, data: item };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch product');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getProductBySlug: async (slug) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${PRODUCT_URL}/slug/${slug}`, { withCredentials: true });
      const item = normalizeProduct(response.data?.data?.product || response.data?.data || null);
      set({ product: item });
      return { success: true, data: item };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch product');
      showError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  clearProduct: () => set({ product: null }),
}));
