import { create } from 'zustand';
import axios from 'axios';
import { showError } from '../utils/toast';
import { API_BASE_URL } from '../config/api';

export type CourseRecord = {
  [key: string]: unknown;
  id?: string;
  _id?: string;
  slug?: string;
  title: string;
  shortDescription?: string | null;
  instructorName?: string | null;
  language?: string | null;
  level?: string | null;
  category?: string | null;
  platformName?: string | null;
  platformUrl?: string | null;
  redirectUrl?: string | null;
  thumbnail?: string | null;
  tags?: string[];
  currency?: string;
  price?: number;
  originalPrice?: number | null;
  pricePaise?: number;
  originalPricePaise?: number;
  totalDurationMinutes?: number;
  totalReviews?: number;
  rating?: number;
  isFree?: boolean;
  isFeatured?: boolean;
};
type CourseParams = Record<string, string | number | boolean | undefined>;
type CourseResult = { success: boolean; data?: CourseRecord[] | CourseRecord | null; error?: string };
type CourseState = {
  courses: CourseRecord[];
  course: CourseRecord | null;
  loading: boolean;
  error: string | null;
  getCourses: (params?: CourseParams) => Promise<CourseResult>;
  getCourseById: (id: string) => Promise<CourseResult>;
  getCourseBySlug: (slug: string) => Promise<CourseResult>;
  clearCourse: () => void;
};

function normalizeCourse(value: unknown): CourseRecord | null {
  if (!value || typeof value !== 'object') return null;
  const course = value as CourseRecord;
  return {
    ...course,
    title: typeof course.title === 'string' ? course.title : '',
    _id: course._id ?? course.id,
    price: course.price ?? (course.pricePaise != null ? course.pricePaise / 100 : 0),
    originalPrice:
      course.originalPrice ?? (course.originalPricePaise != null ? course.originalPricePaise / 100 : null),
  };
}

const COURSE_URL = `${API_BASE_URL}/course-links`;
const apiMessage = (error: unknown, fallback: string): string => {
  if (error && typeof error === 'object') {
    const response = (error as { response?: { data?: { message?: unknown } } }).response;
    if (typeof response?.data?.message === 'string') return response.data.message;
  }
  return fallback;
};

export const useCourseStore = create<CourseState>((set) => ({
  courses: [],
  course: null,
  loading: false,
  error: null,
  getCourses: async (params = {}) => {
    try {
      set({ loading: true, error: null });
      const safeParams =
        params.limit !== undefined ? { ...params, limit: Math.min(Number(params.limit) || 50, 200) } : params;
      const response = await axios.get(COURSE_URL, { params: safeParams });
      const raw = (response.data as { data?: unknown }).data;
      const records = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
          ? (raw as { items: unknown[] }).items
          : [];
      const list = records
        .map((record: unknown) => normalizeCourse(record))
        .filter((item): item is CourseRecord => item !== null);
      set({ courses: list });
      return { success: true, data: list };
    } catch (error) {
      showError(error);
      const message = apiMessage(error, 'Failed to fetch courses');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getCourseById: async (id) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${COURSE_URL}/${id}`);
      const item = normalizeCourse(response.data?.data);
      set({ course: item });
      return { success: true, data: item };
    } catch (error) {
      showError(error);
      const message = apiMessage(error, 'Failed to fetch course');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getCourseBySlug: async (slug) => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(`${COURSE_URL}/slug/${slug}`);
      const item = normalizeCourse(response.data?.data);
      set({ course: item });
      return { success: true, data: item };
    } catch (error) {
      showError(error);
      const message = apiMessage(error, 'Failed to fetch course');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  clearCourse: () => set({ course: null }),
}));
