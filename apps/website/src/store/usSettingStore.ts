import axios from 'axios';
import { create } from 'zustand';
import { API_BASE_URL as BASE_URL } from '../config/api';

type JsonRecord = Record<string, unknown>;
type Result<T = unknown> = { success: boolean; data?: T; error?: string };
export interface SettingState {
  loading: boolean;
  error: string | null;
  blogs: JsonRecord[];
  blog: JsonRecord | null;
  seo: JsonRecord | null;
  seoPage: string | null;
  banners: JsonRecord[];
  testimonials: JsonRecord[];
  testimonial: JsonRecord | null;
  settings: JsonRecord | null;
  faqs: JsonRecord[];
  faq: JsonRecord | null;
  media: JsonRecord[];
  singleMedia: JsonRecord | null;
  blogLoading: boolean;
  blogError: string | null;
  fetchSeoByPage: (name: string) => Promise<JsonRecord | null>;
  fetchBlogs: (params?: JsonRecord) => Promise<void>;
  fetchBlogBySlug: (slug: string) => Promise<void>;
  fetchFrontendBanners: (page?: string) => Promise<void>;
  fetchTestimonials: (params?: JsonRecord) => Promise<void>;
  fetchTestimonialById: (id: string) => Promise<void>;
  createInquiry: (payload: JsonRecord) => Promise<Result>;
  fetchSettings: () => Promise<JsonRecord | null>;
  fetchFAQs: (params?: JsonRecord) => Promise<JsonRecord[]>;
  fetchFAQsByPage: (page: string) => Promise<JsonRecord[]>;
  fetchFAQById: (id: string) => Promise<JsonRecord | null>;
  fetchMedia: (params?: JsonRecord) => Promise<JsonRecord[] | null>;
  fetchMediaById: (id: string) => Promise<JsonRecord | null>;
}
const INQUIRY_URL = `${BASE_URL}/inquiry`;
const BLOG_URL = `${BASE_URL}/blogs`;
const TESTIMONIAL_URL = `${BASE_URL}/testimonial`;
const BANNER_URL = `${BASE_URL}/banners`;
const SEO_URL = `${BASE_URL}/seo`;
const FAQ_URL = `${BASE_URL}/faqs`;
const MEDIA_URL = `${BASE_URL}/media`;
const record = (value: unknown): JsonRecord =>
  value && typeof value === 'object' ? (value as JsonRecord) : {};
const list = (value: unknown): JsonRecord[] =>
  Array.isArray(value)
    ? value.filter((item): item is JsonRecord => Boolean(item && typeof item === 'object'))
    : [];
const errorMessage = (error: unknown, fallback: string): string => {
  if (axios.isAxiosError(error)) {
    const data = record(error.response?.data);
    const nested = record(data.error);
    if (typeof nested.message === 'string') return nested.message;
    if (typeof data.message === 'string') return data.message;
  }
  return error instanceof Error && error.message ? error.message : fallback;
};
const normalizeList = (value: unknown): JsonRecord[] =>
  list(Array.isArray(value) ? value : record(value).items).map((item) => ({
    ...item,
    _id: item._id ?? item.id,
    isActive: item.isActive ?? true,
  }));

export const useSettingStore = create<SettingState>((set, get) => ({
  loading: false,
  error: null,
  blogs: [],
  blog: null,
  seo: null,
  seoPage: null,
  banners: [],
  testimonials: [],
  testimonial: null,
  settings: null,
  faqs: [],
  faq: null,
  media: [],
  singleMedia: null,
  blogLoading: false,
  blogError: null,
  fetchSeoByPage: async (name) => {
    set({ seo: null, seoPage: name });
    try {
      const res = await axios.get(`${SEO_URL}/${encodeURIComponent(name)}`);
      const data = record(record(res.data).data);
      if (get().seoPage === name) set({ seo: data });
      return Object.keys(data).length ? data : null;
    } catch {
      return null;
    }
  },
  fetchBlogs: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(BLOG_URL, { params });
      set({ blogs: list(record(record(res.data).data).blogs) });
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch blogs') });
    } finally {
      set({ loading: false });
    }
  },
  fetchBlogBySlug: async (slug) => {
    set({ blog: null, blogLoading: true, blogError: null });
    try {
      const data = record(
        record((await axios.get(`${BLOG_URL}/slug/${encodeURIComponent(slug)}`)).data).data,
      );
      set({
        blog: {
          ...data,
          tag: data.tag ?? (Array.isArray(data.tags) ? data.tags[0] : undefined),
          author: data.author && {
            ...record(data.author),
            picture: record(data.author).picture ?? record(data.author).avatar ?? null,
          },
        },
      });
    } catch (error) {
      set({ blogError: errorMessage(error, 'Failed to fetch blog') });
    } finally {
      set({ blogLoading: false });
    }
  },
  fetchFrontendBanners: async (page = 'home') => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${BANNER_URL}/frontend`, { params: { page } });
      const data = record(record(res.data).data);
      set({ banners: page === 'home' ? list(data.sliders) : data.banner ? [record(data.banner)] : [] });
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch banners') });
    } finally {
      set({ loading: false });
    }
  },
  fetchTestimonials: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(TESTIMONIAL_URL, { params });
      set({
        testimonials: list(record(record(res.data).data).items).map((item) => ({
          ...item,
          _id: item._id ?? item.id,
        })),
      });
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch testimonials') });
    } finally {
      set({ loading: false });
    }
  },
  fetchTestimonialById: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${TESTIMONIAL_URL}/${id}`);
      set({ testimonial: record(res.data) });
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch testimonial') });
    } finally {
      set({ loading: false });
    }
  },
  createInquiry: async (payload) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.post(INQUIRY_URL, payload, { withCredentials: true });
      return { success: true, data: res.data };
    } catch (error) {
      const message = errorMessage(error, 'Failed to submit inquiry');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  fetchSettings: async () => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${BASE_URL}/settings`);
      const data = record(record(res.data).data);
      set({ settings: data });
      return Object.keys(data).length ? data : null;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch settings') });
      return null;
    } finally {
      set({ loading: false });
    }
  },
  fetchFAQs: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(FAQ_URL, { params });
      const data = record(res.data).data;
      const values = normalizeList(data);
      set({ faqs: values });
      return values;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch FAQs') });
      return [];
    } finally {
      set({ loading: false });
    }
  },
  fetchFAQsByPage: async (page) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(FAQ_URL, { params: { page } });
      const values = normalizeList(record(res.data).data);
      set({ faqs: values });
      return values;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch FAQs') });
      return [];
    } finally {
      set({ loading: false });
    }
  },
  fetchFAQById: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${FAQ_URL}/${id}`);
      const data = record(res.data).data;
      set({ faq: record(data) });
      return data && typeof data === 'object' ? (data as JsonRecord) : null;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch FAQ') });
      return null;
    } finally {
      set({ loading: false });
    }
  },
  fetchMedia: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(MEDIA_URL, { params });
      const values = normalizeList(record(res.data).data);
      set({ media: values });
      return values;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch media') });
      return null;
    } finally {
      set({ loading: false });
    }
  },
  fetchMediaById: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${MEDIA_URL}/${id}`);
      const data = record(res.data).data;
      set({ singleMedia: record(data) });
      return data && typeof data === 'object' ? (data as JsonRecord) : null;
    } catch (error) {
      set({ error: errorMessage(error, 'Failed to fetch media details') });
      return null;
    } finally {
      set({ loading: false });
    }
  },
}));
