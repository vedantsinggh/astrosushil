/* eslint-disable no-unused-vars */
import { create } from "zustand";
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../config/api";
const INQUIRY_URL = `${BASE_URL}/inquiry`;
const BLOG_URL = `${BASE_URL}/blogs`;
const TESTIMONIAL_URL = `${BASE_URL}/testimonial`;
const NEWSLETTER_URL = `${BASE_URL}/newsletter`;
const BANNER_URL = `${BASE_URL}/banners`;
const SEO_URL = `${BASE_URL}/seo`;
const SETTINGS_URL = `${BASE_URL}/settings`;
const FAQ_URL = `${BASE_URL}/faqs`;
const MEDIA_URL = `${BASE_URL}/media`;
const authHeader = () => ({ withCredentials: true });

export const useSettingStore = create((set, get) => ({
  loading: false,
  error: null,
  blogs: [],
  blog: null,

  seo: null,

  // SEO meta of one page. It neither touches the shared `loading`/`error` flags (a page without an
  // SEO record answers 404, which is normal) nor keeps the previous page's meta: `seo` is cleared
  // first and only set when the answer is still for the page last asked for.
  seoPage: null,
  fetchSeoByPage: async (name) => {
    set({ seo: null, seoPage: name });
    try {
      const res = await axios.get(`${SEO_URL}/${encodeURIComponent(name)}`);
      const data = res.data?.data || null;
      if (get().seoPage === name) set({ seo: data });
      return data;
    } catch {
      return null;
    }
  },

  fetchBlogs: async (params = {}) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(BLOG_URL, { params });

      set({
        blogs: res.data?.data?.blogs || [],
      });
    } catch (err) {
      set({ error: err.response?.data?.message || "" });
    } finally {
      set({ loading: false });
    }
  },

  // One blog post by slug. Uses its own flags: the shared `loading`/`error` are also driven by
  // the settings, SEO and other calls running on the same page, so reading them here showed
  // "Blog not found" while the post was still loading.
  blogLoading: false,
  blogError: null,
  fetchBlogBySlug: async (slug) => {
    set({ blog: null, blogLoading: true, blogError: null });
    try {
      const res = await axios.get(`${BLOG_URL}/slug/${encodeURIComponent(slug)}`);
      const data = res.data?.data || null;
      // The API sends `tags` (a list) and `author.avatar`; the page reads `tag` and `author.picture`.
      set({
        blog: data && {
          ...data,
          tag: data.tag ?? (Array.isArray(data.tags) ? data.tags[0] : undefined),
          author: data.author && {
            ...data.author,
            picture: data.author.picture ?? data.author.avatar ?? null,
          },
        },
      });
    } catch (err) {
      set({
        blogError:
          err.response?.data?.error?.message ||
          err.response?.data?.message ||
          "Failed to fetch blog",
      });
    } finally {
      set({ blogLoading: false });
    }
  },
  banners: [],

  fetchFrontendBanners: async (page = "home") => {
    try {
      set({ loading: true, error: null });

      let responseData = null;

      if (page === "home" && window.__heroBanners) {
        const preloaded = await window.__heroBanners;
        window.__heroBanners = null;
        if (preloaded?.data) responseData = preloaded.data;
      }

      if (!responseData) {
        const res = await axios.get(`${BANNER_URL}/frontend`, { params: { page } });
        responseData = res.data?.data;
      }

      set({
        banners:
          page === "home"
            ? responseData?.sliders || []
            : responseData?.banner
              ? [responseData.banner]
              : [],
      });
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch banners",
      });
    } finally {
      set({ loading: false });
    }
  },

  testimonials: [],
  testimonial: null,

  fetchTestimonials: async (params = {}) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(TESTIMONIAL_URL, { params });

      set({
        testimonials: (res.data?.data?.items || []).map((item) => ({
          ...item,
          _id: item._id ?? item.id,
        })),
      });
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch testimonials",
      });
    } finally {
      set({ loading: false });
    }
  },
  fetchTestimonialById: async (id) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${TESTIMONIAL_URL}/${id}`);
      set({ testimonial: res.data });
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch testimonial",
      });
    } finally {
      set({ loading: false });
    }
  },

  createInquiry: async (payload) => {
    try {
      set({ loading: true, error: null });
      const res = await axios.post(INQUIRY_URL, payload, { withCredentials: true });
      return { success: true, data: res.data };
    } catch (err) {
      // API errors are { error: { code, message, details } }; a validation error's first detail
      // names the field, which reads better than the generic "Invalid request data".
      const apiError = err.response?.data?.error;
      const message =
        apiError?.details?.[0]?.message ||
        apiError?.message ||
        err.response?.data?.message ||
        "Failed to submit inquiry";
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },

  settings: null,

  fetchSettings: async () => {
    try {
      set({ loading: true, error: null });
      const res = await axios.get(`${BASE_URL}/settings`);
      set({ settings: res.data?.data || null });
      return res.data?.data;
    } catch (err) {
      set({ error: err.response?.data?.message || "Failed to fetch settings" });
      return null;
    } finally {
      set({ loading: false });
    }
  },

  faqs: [],
  faq: null,

  fetchFAQs: async (params = {}) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(FAQ_URL, { params });
      const list = (Array.isArray(res.data?.data) ? res.data.data : res.data?.data?.items || []).map(
        (item) => ({ ...item, _id: item._id ?? item.id, isActive: item.isActive ?? true }),
      );

      set({
        faqs: list,
      });

      return list;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch FAQs",
      });
      return [];
    } finally {
      set({ loading: false });
    }
  },

  fetchFAQsByPage: async (page) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(FAQ_URL, {
        params: { page },
      });
      const list = (Array.isArray(res.data?.data) ? res.data.data : res.data?.data?.items || []).map(
        (item) => ({ ...item, _id: item._id ?? item.id, isActive: item.isActive ?? true }),
      );

      set({
        faqs: list,
      });

      return list;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch FAQs",
      });
      return [];
    } finally {
      set({ loading: false });
    }
  },

  fetchFAQById: async (id) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(`${FAQ_URL}/${id}`);

      set({
        faq: res.data?.data || null,
      });

      return res.data?.data;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch FAQ",
      });
      return null;
    } finally {
      set({ loading: false });
    }
  },
  media: [],
  singleMedia: null,
  fetchMedia: async (params = {}) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(MEDIA_URL, { params });
      const list = (Array.isArray(res.data?.data) ? res.data.data : res.data?.data?.items || []).map(
        (item) => ({ ...item, _id: item._id ?? item.id, isActive: item.isActive ?? true }),
      );

      set({
        media: list,
      });

      return list;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch media",
      });

      return null;
    } finally {
      set({ loading: false });
    }
  },

  fetchMediaById: async (id) => {
    try {
      set({ loading: true, error: null });

      const res = await axios.get(`${MEDIA_URL}/${id}`);

      set({
        singleMedia: res.data?.data || null,
      });

      return res.data?.data;
    } catch (err) {
      set({
        error: err.response?.data?.message || "Failed to fetch media details",
      });

      return null;
    } finally {
      set({ loading: false });
    }
  },
}));
