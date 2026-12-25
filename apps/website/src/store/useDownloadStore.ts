import { create } from 'zustand';
import axios from 'axios';
import { extractErrorMessage, showError } from '../utils/toast';
import { API_BASE_URL } from '../config/api';

export type DownloadRecord = { id?: string; _id?: string; [key: string]: unknown };
type DownloadState = {
  downloads: DownloadRecord[];
  loading: boolean;
  error: string | null;
  getDownloads: () => Promise<{ success: boolean; error?: string }>;
  getSignedDownloadUrl: (
    downloadId: string,
    assetIndex?: number,
  ) => Promise<{ success: boolean; url?: string; error?: string }>;
};
const URL = `${API_BASE_URL}/account/downloads`;

export const useDownloadStore = create<DownloadState>((set) => ({
  downloads: [],
  loading: false,
  error: null,
  getDownloads: async () => {
    try {
      set({ loading: true, error: null });
      const response = await axios.get(URL, { withCredentials: true });
      const data = response.data?.data;
      set({
        downloads: (Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : []).filter(
          (item: unknown): item is DownloadRecord => Boolean(item && typeof item === 'object'),
        ),
      });
      return { success: true };
    } catch (error) {
      const message = extractErrorMessage(error, 'Failed to fetch downloads');
      set({ error: message });
      return { success: false, error: message };
    } finally {
      set({ loading: false });
    }
  },
  getSignedDownloadUrl: async (downloadId, assetIndex) => {
    try {
      const response = await axios.get(`${URL}/${downloadId}`, {
        withCredentials: true,
        params: Number.isInteger(assetIndex) ? { assetIndex } : undefined,
      });
      const data = response.data?.data as { downloadUrl?: string; url?: string; file?: string } | undefined;
      const url = data?.downloadUrl || data?.url || data?.file || response.data?.url;
      if (url) {
        const opened = window.open(url, '_blank');
        if (opened) opened.opener = null;
        else window.location.assign(url);
      }
      return { success: true, url };
    } catch (error) {
      showError(error);
      return { success: false, error: extractErrorMessage(error, 'Download failed') };
    }
  },
}));
