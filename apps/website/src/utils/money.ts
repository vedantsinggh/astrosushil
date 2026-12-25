/** Backend money values are integer paise; this helper converts them for display. */
export function paiseToRupees(value: number | null | undefined): number | null | undefined {
  return value == null ? value : Number(value) / 100;
}
