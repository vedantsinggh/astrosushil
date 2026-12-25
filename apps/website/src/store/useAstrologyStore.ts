import { create } from 'zustand';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

export type AstrologyData = Record<string, unknown>;
export type AstrologyParams = Record<string, unknown>;
type RequestResult = { success: boolean; data?: unknown; error?: string };
type AstrologyState = {
  loading: boolean;
  error: string | null;
  kundli: AstrologyData | null;
  birthChart: AstrologyData | null;
  dashaData: AstrologyData | null;
  formData: AstrologyParams | null;
  kpAstrology: AstrologyData | null;
  lalKitab: AstrologyData | null;
  panchang: AstrologyData | null;
  numerology: AstrologyData | null;
  matchMaking: AstrologyData | null;
  dailyHoroscope: AstrologyData | null;
  handleRequest: (
    url: string,
    params: AstrologyParams,
    key: keyof Pick<AstrologyState, 'kundli' | 'birthChart' | 'dashaData' | 'matchMaking' | 'dailyHoroscope'>,
    method?: string,
  ) => Promise<RequestResult>;
  getGeoDetails: (params: AstrologyParams) => Promise<RequestResult>;
  generateKundli: (params: AstrologyParams) => Promise<RequestResult>;
  generateBirthChart: (params: AstrologyParams) => Promise<RequestResult>;
  generateDasha: (params: AstrologyParams) => Promise<RequestResult>;
  generateMatchMaking: (params: AstrologyParams) => Promise<RequestResult>;
  getDailyHoroscope: (params: AstrologyParams) => Promise<RequestResult>;
  clearAll: () => void;
  clearError: () => void;
};
const BASE_URL = API_BASE_URL;
const apiError = (error: unknown): string => {
  if (error && typeof error === 'object') {
    const data = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })
      .response?.data;
    if (typeof data?.error?.message === 'string') return data.error.message;
    if (typeof data?.message === 'string') return data.message;
  }
  return 'Something went wrong';
};

export const useAstrologyStore = create<AstrologyState>((set, get) => ({
  loading: false,
  error: null,
  kundli: null,
  birthChart: null,
  dashaData: null,
  formData: null,
  kpAstrology: null,
  lalKitab: null,
  panchang: null,
  numerology: null,
  matchMaking: null,
  dailyHoroscope: null,
  handleRequest: async (url, params, key, method = 'get') => {
    try {
      set({ loading: true, error: null });
      const response =
        method.toLowerCase() === 'post'
          ? await axios.post(`${BASE_URL}${url}`, params)
          : await axios.get(`${BASE_URL}${url}`, { params });
      set({ [key]: (response.data?.data || response.data) as AstrologyData } as Partial<AstrologyState>);
      return { success: true, data: response.data };
    } catch (error) {
      const message = apiError(error);
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getGeoDetails: async (params) => {
    try {
      const response = await axios.get(`${BASE_URL}/astrology/geo-details`, { params });
      return { success: true, data: response.data?.data || response.data };
    } catch (error) {
      return { success: false, error: apiError(error) };
    }
  },
  generateKundli: async (params) => {
    set({ formData: params, birthChart: null });
    const updated: AstrologyParams = {
      latitude: params.latitude,
      longitude: params.longitude,
      dob: params.dob,
      hour: params.hour,
      min: params.min,
      ...(params.timezone ? { timezone: params.timezone } : {}),
      label:
        'astro_details,basic_panchang,planets,manglik,kalsarpa_details,pitra_dosha_report,sadhesati_current_status,vimshottri_antar_vdasha',
    };
    return get().handleRequest('/astrology/generate-kundli', updated, 'kundli');
  },
  generateBirthChart: (params) => get().handleRequest('/astrology/generate-kundli', params, 'birthChart'),
  generateDasha: (params) => get().handleRequest('/astrology/generate-kundli', params, 'dashaData'),
  generateMatchMaking: (params) => get().handleRequest('/astrology/match-making', params, 'matchMaking'),
  getDailyHoroscope: (params) =>
    get().handleRequest('/astrology/daily-horoscope', params, 'dailyHoroscope', 'post'),
  clearAll: () =>
    set({
      kundli: null,
      birthChart: null,
      dashaData: null,
      formData: null,
      kpAstrology: null,
      lalKitab: null,
      panchang: null,
      numerology: null,
      matchMaking: null,
      dailyHoroscope: null,
      error: null,
    }),
  clearError: () => set({ error: null }),
}));
