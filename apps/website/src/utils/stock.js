// Mirrors the backend's own stock semantics (astro-sushil-backend's
// order.controller.js: claimOneItemStock/reduceStock) — `stock` is the
// authoritative available count all the way down to the sub-variant level,
// and checkout genuinely fails once it's exhausted. So 0 here is a real
// "can't be purchased" signal, not just an unset/untracked field.
// A negative stock (the API's -1) means stock is not tracked: never out of stock.

const outOfStock = (stock) => (stock ?? 0) === 0;

export function isVariantOutOfStock(variant) {
  if (!variant) return false;
  if (variant.subVariants?.length) {
    return variant.subVariants.every((sv) => outOfStock(sv.stock));
  }
  return outOfStock(variant.stock);
}

export function isProductOutOfStock({ stock, variants } = {}) {
  if (variants?.length) {
    return variants.every((v) => isVariantOutOfStock(v));
  }
  return outOfStock(stock);
}
