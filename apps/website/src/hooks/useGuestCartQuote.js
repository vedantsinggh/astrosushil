import { useEffect, useState } from "react";
import { useGuestCartStore } from "../store/useGuestCartStore";
import { quoteGuestCart } from "../utils/checkout-api";
import { paiseToRupees } from "../utils/money";
import { CHECKOUT_OTP_ENABLED } from "../config/features";

function normalizeQuote(data) {
  const cart = { ...data };

  for (const key of [
    "subTotal", "discount", "shipping",
    "tax", "taxIncluded", "totalAmount"
  ]) {
    if (key in cart) {
      cart[key] = paiseToRupees(cart[key]);
    }
  }

  cart.items = data.items.map(item => {
    const source = item.guestSource;

    if (!source || typeof source.productId !== "string") {
      throw new Error("Invalid guest cart mapping");
    }

    const normalized = {
      ...item,
      canonicalProductId: item.product,
      canonicalVariantId: item.variantId,
      product: source.productId,
      variantId: source.variantId ?? null,
    };

    for (const key of [
      "price", "mrp", "total", "discount", "taxAmount"
    ]) {
      if (key in normalized) {
        normalized[key] = paiseToRupees(normalized[key]);
      }
    }

    return normalized;
  });

  return cart;
}

export function useGuestCartQuote(enabled = true) {
  const items = useGuestCartStore(s => s.items);
  const active = CHECKOUT_OTP_ENABLED && enabled;

  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!active || !items.length) return;

    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        const data = await quoteGuestCart(items);

        if (!cancelled) {
          setResult({
            source: items,
            retry,
            cart: normalizeQuote(data),
            error: null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setResult({
            source: items,
            retry,
            cart: null,
            error:
              err.response?.data?.error?.message ||
              err.response?.data?.message ||
              "Unable to calculate cart. Please try again.",
          });
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, items, retry]);

  const current =
    active &&
    result?.source === items &&
    result?.retry === retry;

  return {
    cart: current ? result.cart : null,
    loading: active && items.length > 0 && !current,
    error: current ? result.error : null,
    ready: Boolean(current && result.cart),
    refresh: () => setRetry(value => value + 1),
  };
}
