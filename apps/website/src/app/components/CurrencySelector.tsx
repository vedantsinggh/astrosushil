'use client';

import { useCurrencyStore } from '../../store/useCurrencyStore';

type CurrencyState = {
  currency: string;
  supportedCurrencies: Record<string, { symbol: string }>;
  setCurrency: (currency: string) => Promise<void>;
};

export default function CurrencySelector() {
  const store = useCurrencyStore as unknown as (selector: (state: CurrencyState) => unknown) => unknown;
  const currency = store((state) => state.currency) as string;
  const supportedCurrencies = store(
    (state) => state.supportedCurrencies,
  ) as CurrencyState['supportedCurrencies'];
  const setCurrency = store((state) => state.setCurrency) as CurrencyState['setCurrency'];

  return (
    <>
      <label className="sr-only" htmlFor="site-currency">
        Currency
      </label>
      <select
        id="site-currency"
        value={currency}
        onChange={(event) => void setCurrency(event.target.value)}
        className="rounded-md bg-white px-2 py-1.5 text-sm font-medium text-black outline-none"
      >
        {Object.entries(supportedCurrencies).map(([code, config]) => (
          <option key={code} value={code}>
            {code} ({config.symbol})
          </option>
        ))}
      </select>
    </>
  );
}
