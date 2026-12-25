export type StockVariant = {
  stock?: number | null;
  subVariants?: readonly StockVariant[] | null;
};

export type StockProduct = {
  stock?: number | null;
  variants?: readonly StockVariant[] | null;
};

const outOfStock = (stock: number | null | undefined): boolean => (stock ?? 0) === 0;

export function isVariantOutOfStock(variant: StockVariant | null | undefined): boolean {
  if (!variant) return false;
  if (variant.subVariants?.length)
    return variant.subVariants.every((subVariant) => outOfStock(subVariant.stock));
  return outOfStock(variant.stock);
}

export function isProductOutOfStock(product: StockProduct = {}): boolean {
  if (product.variants?.length) return product.variants.every(isVariantOutOfStock);
  return outOfStock(product.stock);
}
