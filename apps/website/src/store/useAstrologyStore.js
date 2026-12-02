import { create } from "zustand";
import axios from "axios";

import { API_BASE_URL as BASE_URL } from "../config/api";

export const useAstrologyStore = create(
  // persist(
  (set, get) => {
    return {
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

      handleRequest: async (url, params, key, method = "get") => {
        try {
          set({ loading: true, error: null });

          const m = String(method || "get").toLowerCase();
          const res =
            m === "post"
              ? await axios.post(`${BASE_URL}${url}`, params)
              : await axios.get(`${BASE_URL}${url}`, { params });

          set({ [key]: res.data?.data || res.data });

          return { success: true, data: res.data };
        } catch (err) {
          const message =
            err?.response?.data?.error?.message ||
            err?.response?.data?.message ||
            "Something went wrong";

          set({ error: message });

          return { success: false, error: message };
        } finally {
          set({ loading: false });
        }
      },

      getGeoDetails: async (params) => {
        try {
          const res = await axios.get(`${BASE_URL}/astrology/geo-details`, {
            params,
          });

          return { success: true, data: res.data?.data || res.data };
        } catch (err) {
          return {
            success: false,
            error: err?.response?.data?.message,
          };
        }
      },

      generateKundli: async (params) => {
        // A new kundli: drop the previous person's chart so it is never shown for this one.
        set({ formData: params, birthChart: null });

        const updatedParams = {
          latitude: params.latitude,
          longitude: params.longitude,
          dob: params.dob,
          hour: params.hour,
          min: params.min,
          // IANA zone of the birth place from place search; without it the API may refuse the
          // request (TIMEZONE_REQUIRED) when it has not cached the zone for these coordinates.
          ...(params.timezone ? { timezone: params.timezone } : {}),
          label:
            "astro_details,basic_panchang,planets,manglik,kalsarpa_details,pitra_dosha_report,sadhesati_current_status,vimshottri_antar_vdasha",
        };

        // const isSameRequest = (savedForm) =>
        //   savedForm?.name === params.name &&
        //   savedForm?.dob === params.dob &&
        //   String(savedForm?.latitude) === String(params.latitude) &&
        //   String(savedForm?.longitude) === String(params.longitude) &&
        //   String(savedForm?.hour) === String(params.hour) &&
        //   String(savedForm?.min) === String(params.min);

        // const cachedState = get();
        // if (cachedState?.kundli && isSameRequest(cachedState.formData)) {
        //   // console.log("data from persisted store", cachedState);
        //   return { success: true, data: cachedState.kundli };
        // }

        // const stored = localStorage.getItem("astrology-store");
        // if (stored) {
        //   try {
        //     const data = JSON.parse(stored);
        //     if (data?.kundli && isSameRequest(data.formData)) {
        //       // console.log("data from localstorage", data);
        //       set({ kundli: data.kundli });
        //       return { success: true, data: data.kundli };
        //     }
        //   } catch (err) {
        //     console.warn(
        //       "Failed to parse astrology-store from localStorage",
        //       err,
        //     );
        //   }
        // }

        const result = await get().handleRequest(
          "/astrology/generate-kundli",
          updatedParams,
          "kundli",
        );

        return result;
      },

      generateBirthChart: async (params) =>
        await get().handleRequest(
          "/astrology/generate-kundli",
          params,
          "birthChart",
        ),

      generateDasha: async (params) =>
        await get().handleRequest(
          "/astrology/generate-kundli",
          params,
          "dashaData",
        ),

      generateMatchMaking: async (params) =>
        await get().handleRequest(
          "/astrology/match-making",
          params,
          "matchMaking",
        ),

      getDailyHoroscope: async (params) =>
        await get().handleRequest(
          "/astrology/daily-horoscope",
          params,
          "dailyHoroscope",
          "post",
        ),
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
    };
  },
  {
    name: "astrology-store",
    partialize: (state) => ({
      kundli: state.kundli,
      birthChart: state.birthChart,
      dashaData: state.dashaData,
      formData: state.formData,
    }),
  },
  // ),
);
