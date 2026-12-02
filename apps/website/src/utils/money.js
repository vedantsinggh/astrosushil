/**
 * The backend returns every money amount in paise (integer minor units).
 * Converts one to rupees for display; null/undefined pass through unchanged.
 */
export const paiseToRupees = (value) =>
  value == null ? value : Number(value) / 100;
