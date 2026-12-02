

import { create } from "zustand";
import axios from "axios";
import { showError, extractErrorMessage } from "../utils/toast";

import { API_BASE_URL as BASE_URL } from "../config/api";

export const useDownloadStore = create((set) => ({
  downloads: [],
  loading: false,
  error: null,

  getDownloads: async () => {
    try {
      set({
        loading: true,
        error: null,
      });

      const res = await axios.get(`${BASE_URL}/account/downloads`, {
        withCredentials: true,
      });

      set({
        downloads: res.data?.data?.items || res.data?.data || [],
      });

      return {
        success: true,
      };
    } catch (err) {
      const msg = extractErrorMessage(err, "Failed to fetch downloads");

      set({
        error: msg,
      });

      return {
        success: false,
        error: msg,
      };
    } finally {
      set({
        loading: false,
      });
    }
  },

  // `assetIndex` picks one file of a bundle; without it the purchase's own file is sent.
  getSignedDownloadUrl: async (downloadId, assetIndex) => {
    try {
      const res = await axios.get(`${BASE_URL}/account/downloads/${downloadId}`, {
        withCredentials: true,
        params: Number.isInteger(assetIndex) ? { assetIndex } : undefined,
      });
      const data = res.data?.data;
      const url = data?.downloadUrl || data?.url || data?.file || res.data?.url;
      if (url) {
        // The link arrives after an await, so a browser may block the new tab: open it here then.
        // ("noopener" would make window.open return null even when it opens, so cut the opener
        // link by hand.)
        const opened = window.open(url, "_blank");
        if (opened) opened.opener = null;
        else window.location.assign(url);
      }
      return { success: true, url };
    } catch (err) {
      showError(err);
      return {
        success: false,
        error: err?.response?.data?.error?.message || err?.response?.data?.message || "Download failed",
      };
    }
  },
}));
