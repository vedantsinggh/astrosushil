import { useCurrencyStore } from '../store/useCurrencyStore';

export type CurrencyHook = {
  currency: string;
  rates: Record<string, number>;
  convert: (amount: number | string | null | undefined) => string | null;
};

export function useCurrency(): CurrencyHook {
  const currency = useCurrencyStore((state) => state.currency);
  const rates = useCurrencyStore((state) => state.rates);
  const convert = (amount: number | string | null | undefined): string | null => {
    const value = Number(amount || 0);
    if (!value) return null;
    const safeCurrency = typeof currency === 'string' ? currency : 'INR';
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency: safeCurrency,
      maximumFractionDigits: 2,
    }).format(value * (rates[safeCurrency] || 1));
  };
  return { currency, convert, rates };
}
