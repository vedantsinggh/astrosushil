import { create } from 'zustand';
import axios from 'axios';
import { showError } from '../utils/toast';
import { API_BASE_URL } from '../config/api';

export type CategoryRecord = {
  id?: string;
  _id?: string;
  name: string;
  source?: unknown;
  image?: { url?: string } | string | null;
  description?: string | null;
};
export type CategoryGroup = {
  name: string;
  ids: string[];
  sources: unknown[];
  image: string | null;
  description: string | null;
};
type CategoryState = {
  topLevelCategories: CategoryGroup[];
  subcategories: CategoryGroup[];
  activeCategoryIds: string[];
  activeCategoryDescription: string | null;
  loading: boolean;
  subLoading: boolean;
  categoryResolving: boolean;
  resolveCategoryIdsByName: (name: string, productType?: string) => Promise<string[]>;
  fetchTopLevelCategories: (productType?: string) => Promise<void>;
  fetchSubcategories: (parentIds?: readonly string[], productType?: string) => Promise<void>;
};

const CATEGORY_URL = `${API_BASE_URL}/categories`;
let latestResolveRequestId = 0;
let latestSubcategoriesRequestId = 0;

function normalizeCategory(value: unknown): CategoryRecord | null {
  if (!value || typeof value !== 'object') return null;
  const category = value as CategoryRecord;
  return {
    ...category,
    _id: category._id ?? category.id,
    image:
      typeof category.image === 'object' && category.image?.url === '[object Object]' ? null : category.image,
  };
}

function extractCategories(response: unknown): CategoryRecord[] {
  const data = (response as { data?: { data?: unknown } }).data?.data;
  const list = Array.isArray(data)
    ? data
    : data &&
        typeof data === 'object' &&
        Array.isArray((data as { categories?: unknown[]; items?: unknown[] }).categories)
      ? (data as { categories: unknown[] }).categories
      : data && typeof data === 'object' && Array.isArray((data as { items?: unknown[] }).items)
        ? (data as { items: unknown[] }).items
        : [];
  return list
    .map(normalizeCategory)
    .filter((item): item is CategoryRecord => item !== null && typeof item.name === 'string');
}

function groupByName(categories: readonly CategoryRecord[]): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const category of categories) {
    const key = category.name.trim().toLowerCase();
    const group = groups.get(key) || {
      name: category.name,
      ids: [],
      sources: [],
      image: null,
      description: null,
    };
    if (!groups.has(key)) groups.set(key, group);
    if (category._id) group.ids.push(category._id);
    group.sources.push(category.source);
    const image = typeof category.image === 'object' ? category.image?.url : category.image;
    if (!group.image && image) group.image = image;
    if (!group.description && category.description) group.description = category.description;
  }
  return [...groups.values()];
}

export const useCategoryStore = create<CategoryState>((set) => ({
  topLevelCategories: [],
  subcategories: [],
  activeCategoryIds: [],
  activeCategoryDescription: null,
  loading: false,
  subLoading: false,
  categoryResolving: false,
  resolveCategoryIdsByName: async (name, productType) => {
    const requestId = ++latestResolveRequestId;
    try {
      set({ categoryResolving: true, subcategories: [], activeCategoryDescription: null });
      const response = await axios.get(CATEGORY_URL, {
        params: { search: name, productType, isActive: true, limit: 50 },
      });
      if (requestId !== latestResolveRequestId) return [];
      const matches = extractCategories(response).filter(
        (category) => category.name.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      const ids = matches.flatMap((category) => (category._id ? [category._id] : []));
      set({
        activeCategoryIds: ids,
        activeCategoryDescription: matches.find((category) => category.description)?.description || null,
      });
      return ids;
    } catch (error) {
      if (requestId !== latestResolveRequestId) return [];
      showError(error);
      set({ activeCategoryIds: [], activeCategoryDescription: null });
      return [];
    } finally {
      if (requestId === latestResolveRequestId) set({ categoryResolving: false });
    }
  },
  fetchTopLevelCategories: async (productType) => {
    try {
      set({ loading: true });
      const response = await axios.get(CATEGORY_URL, {
        params: { topLevel: true, productType, isActive: true, limit: 100 },
      });
      set({ topLevelCategories: groupByName(extractCategories(response)) });
    } catch (error) {
      showError(error);
      set({ topLevelCategories: [] });
    } finally {
      set({ loading: false });
    }
  },
  fetchSubcategories: async (parentIds = [], productType) => {
    const requestId = ++latestSubcategoriesRequestId;
    if (!parentIds.length) {
      if (requestId === latestSubcategoriesRequestId) set({ subcategories: [] });
      return;
    }
    try {
      set({ subLoading: true });
      const response = await axios.get(CATEGORY_URL, {
        params: { parent: parentIds.join(','), productType, isActive: true, limit: 100 },
      });
      if (requestId === latestSubcategoriesRequestId)
        set({ subcategories: groupByName(extractCategories(response)) });
    } catch (error) {
      if (requestId === latestSubcategoriesRequestId) showError(error);
    } finally {
      if (requestId === latestSubcategoriesRequestId) set({ subLoading: false });
    }
  },
}));
