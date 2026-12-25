import { create } from 'zustand';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

export type BirthProfile = {
  id?: string;
  _id?: string;
  name?: string;
  gender?: string | null;
  dateOfBirth?: string;
  timeOfBirth?: string;
  placeName?: string;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string;
  isSelf?: boolean;
  [key: string]: unknown;
};
type ProfileResult = { success: boolean; data?: BirthProfile[] | BirthProfile; error?: string };
type BirthProfileState = {
  profiles: BirthProfile[];
  loading: boolean;
  loaded: boolean;
  fetchProfiles: () => Promise<ProfileResult>;
  saveProfile: (profile: BirthProfile) => Promise<ProfileResult>;
  deleteProfile: (id: string) => Promise<{ success: boolean; error?: string }>;
};
const URL = `${API_BASE_URL}/birth-profiles`;
const errorOf = (error: unknown, fallback: string): string => {
  if (error && typeof error === 'object') {
    const data = (error as { response?: { data?: { error?: { message?: unknown }; message?: unknown } } })
      .response?.data;
    if (typeof data?.error?.message === 'string') return data.error.message;
    if (typeof data?.message === 'string') return data.message;
  }
  return fallback;
};

export const useBirthProfileStore = create<BirthProfileState>((set, get) => ({
  profiles: [],
  loading: false,
  loaded: false,
  fetchProfiles: async () => {
    set({ loading: true });
    try {
      const response = await axios.get(URL, { withCredentials: true });
      const list = response.data?.data ?? response.data?.profiles ?? response.data ?? [];
      const profiles = (Array.isArray(list) ? list : [])
        .filter((item: unknown): item is BirthProfile => Boolean(item && typeof item === 'object'))
        .sort((a, b) => Number(Boolean(b.isSelf)) - Number(Boolean(a.isSelf)));
      set({ profiles, loaded: true });
      return { success: true, data: profiles };
    } catch (error) {
      return { success: false, error: errorOf(error, 'Could not load your birth profiles') };
    } finally {
      set({ loading: false });
    }
  },
  saveProfile: async (profile) => {
    const { id, ...body } = profile;
    try {
      const response = id
        ? await axios.patch(`${URL}/${id}`, body, { withCredentials: true })
        : await axios.post(URL, body, { withCredentials: true });
      await get().fetchProfiles();
      return { success: true, data: response.data?.data ?? response.data };
    } catch (error) {
      return { success: false, error: errorOf(error, 'Could not save the birth profile') };
    }
  },
  deleteProfile: async (id) => {
    try {
      await axios.delete(`${URL}/${id}`, { withCredentials: true });
      await get().fetchProfiles();
      return { success: true };
    } catch (error) {
      return { success: false, error: errorOf(error, 'Could not delete the birth profile') };
    }
  },
}));

export function hhmm(time: unknown): string {
  return String(time || '').slice(0, 5);
}
