import { create } from 'zustand';
import { API_BASE_URL } from '../config/api';

export type CurrencyInfo = { label: string; symbol: string };
export type CurrencyState = {
  currency: string;
  supportedCurrencies: Record<string, CurrencyInfo>;
  rates: Record<string, number>;
  loading: boolean;
  setCurrency: (currency: string) => Promise<void>;
  fetchRates: () => Promise<void>;
};

export const useCurrencyStore = create<CurrencyState>((set, get) => ({
  currency: 'INR',
  supportedCurrencies: {
    INR: { label: 'Indian Rupee', symbol: '₹' },
    USD: { label: 'US Dollar', symbol: '$' },
  },
  rates: { INR: 1 },
  loading: false,
  setCurrency: async (currency) => {
    set({ currency });
    await get().fetchRates();
  },
  fetchRates: async () => {
    if (Object.keys(get().rates).length > 1 || get().loading) return;
    try {
      set({ loading: true });
      const response = await fetch(`${API_BASE_URL}/utils/exchange-rates`);
      const data = (await response.json()) as { success?: boolean; rates?: Record<string, number> };
      if (data.success) set({ rates: data.rates || { INR: 1 } });
    } catch (error) {
      console.error('Currency fetch failed', error);
    } finally {
      set({ loading: false });
    }
  },
}));
