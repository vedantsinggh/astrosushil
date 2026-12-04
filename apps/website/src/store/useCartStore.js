import { create } from "zustand";
import axios from "axios";
import { showError, showSuccess, extractErrorMessage } from "../utils/toast";
import { paiseToRupees as toRupees } from "../utils/money";

import { API_BASE_URL as BASE_URL } from "../config/api";
const CART_URL = `${BASE_URL}/cart`;


const normalizeCart = (data) => {
  if (!data || typeof data !== "object") return {};

  const cart = { ...data };

  for (const key of [
    "subTotal", "discount", "shipping",
    "tax", "taxIncluded", "totalAmount"
  ]) {
    if (key in cart) cart[key] = toRupees(cart[key]);
  }

  cart.items = (data.items || []).map((item) => {
    const normalized = { ...item };

    for (const key of [
      "price", "mrp", "total", "discount", "taxAmount"
    ]) {
      if (key in normalized) {
        normalized[key] = toRupees(normalized[key]);
      }
    }

    return normalized;
  });

  return cart;
};

// Finds the cart line for a product and variant. A line whose variant id differs (the caller
// holds the variant code, the cart the row id) still matches when it is the product's only line.
const findCartLine = (items, productId, variantId) => {
  const sameProduct = items.filter((i) => i.product === productId);
  return (
    sameProduct.find((i) => String(i.variantId || "") === String(variantId || "")) ||
    (sameProduct.length === 1 ? sameProduct[0] : undefined)
  );
};

export const useCartStore = create((set, get) => {
  const getAuthHeaders = () => ({ withCredentials: true });

  return {
    cart: [],
    user: null,
    loading: false,
    error: null,

    appliedCoupon: null,
    couponLoading: false,
    couponError: null,

    // Prices the saved cart for one delivery address (shipping depends on the country), in rupees.
    // Does not change the stored cart.
    fetchShippingQuote: async (addressId, signal) => {
      const res = await axios.get(CART_URL, { ...getAuthHeaders(), params: { addressId }, signal });
      return normalizeCart(res.data.data);
    },

    getCartItems: async () => {
      try {
        set({
          loading: true,
          error: null,
        });

        const res = await axios.get(CART_URL, getAuthHeaders());
        const data = res.data?.data;
        const cart = normalizeCart(data);

        set({
          cart,
          user: data?.user || null,
          // The coupon is saved on the cart: show the one the server holds, so a coupon applied
          // earlier (or one that is no longer valid and must be removed) is visible here too.
          appliedCoupon: data?.couponCode
            ? {
                code: data.couponCode,
                discount: data.appliedCoupon ? cart.discount ?? 0 : 0,
                type: "FLAT",
                maxDiscount: null,
              }
            : null,
          ...(data?.couponCode
            ? { couponError: data.couponError?.message ?? null }
            : {}),
        });

        return {
          success: true,
          data: res.data,
        };
      } catch (err) {
        const message =
          extractErrorMessage(err, "Failed to fetch cart items");

        set({
          error: message,
          cart: [],
        });

        return {
          success: false,
          error: message,
        };
      } finally {
        set({ loading: false });
      }
    },

    applyCoupon: async (code) => {
      set({ couponLoading: true, couponError: null });
      try {
        const res = await axios.post(
          `${CART_URL}/coupon`,
          { code: code },
          getAuthHeaders(),
        );

        const data = res.data?.data;

        const appliedCoupon = {
          code: data?.appliedCoupon || data?.couponCode || code,
          discount: toRupees(data?.discount ?? data?.coupon?.discount ?? 0),
          type: data?.coupon?.type || "FLAT",
          maxDiscount: data?.coupon?.maxDiscount ?? null,
        };

        set({ appliedCoupon, couponError: null });

        // Refresh cart so totals are accurate
        await get().getCartItems();

        return { success: true, data: appliedCoupon };
      } catch (err) {
        const message =
          extractErrorMessage(err, "Invalid or expired coupon");
        set({ couponError: message, appliedCoupon: null });
        return { success: false, error: message };
      } finally {
        set({ couponLoading: false });
      }
    },

    removeCoupon: async () => {
      try {
        await axios.delete(`${CART_URL}/coupon`, getAuthHeaders());
        set({ appliedCoupon: null, couponError: null });
        await get().getCartItems();
      } catch {
        set({ appliedCoupon: null, couponError: null });
      }
    },
    addToCart: async (product) => {
      try {
        if (!product?.productId) {
          throw new Error("Product ID is required");
        }

        const payload = {
          productId: product.productId,
          quantity: product.quantity || 1,
        };

        if (product.variantId) {
          payload.variantId = product.variantId;
        }

        const res = await axios.post(
          `${CART_URL}/add`,
          payload,
          getAuthHeaders(),
        );

        await get().getCartItems();

        showSuccess(res);

        return {
          success: true,
          data: res.data,
        };
      } catch (err) {
        showError(err);

        const message =
          extractErrorMessage(err, "Failed to add item to cart");

        return {
          success: false,
          error: message,
        };
      }
    },

    removeFromCart: async (productId, variantId) => {
      try {
        const res = await axios.delete(`${CART_URL}/remove`, {
          data: {
            productId,
            variantId,
          },
          withCredentials: true,
        });

        await get().getCartItems();

        showSuccess(res);

        return {
          success: true,
          data: res.data,
        };
      } catch (err) {
        showError(err);

        return {
          success: false,
          error: extractErrorMessage(err, "Failed to remove item from cart"),
        };
      }
    },

    updateQuantity: async (productId, variantId, quantity) => {
      try {
        const res = await axios.put(
          `${CART_URL}/update`,
          {
            productId,
            variantId,
            quantity,
          },
          getAuthHeaders(),
        );

        await get().getCartItems();

        return {
          success: true,
          data: res.data,
        };
      } catch (err) {
        showError(err);

        return {
          success: false,
          error: extractErrorMessage(err, "Failed to update quantity"),
        };
      }
    },

    incrementQuantity: async (productId, variantId) => {
      const item = findCartLine(get().cart?.items || [], productId, variantId);

      if (!item) {
        return;
      }

      return await get().updateQuantity(
        productId,
        item.variantId ?? variantId,
        item.quantity + 1,
      );
    },

    decrementQuantity: async (productId, variantId) => {
      const item = findCartLine(get().cart?.items || [], productId, variantId);

      if (!item) {
        return;
      }

      const newQty = item.quantity - 1;

      if (newQty <= 0) {
        return await get().removeFromCart(productId, item.variantId ?? variantId);
      }

      return await get().updateQuantity(productId, item.variantId ?? variantId, newQty);
    },

    clearCart: () => {
      set({
        cart: [],
        user: null,
        error: null,
        appliedCoupon: null,
        couponError: null,
      });
    },

    getCartItemCount: () => {
      const items = get().cart?.items || [];

      return items.reduce((total, item) => total + (item.quantity || 0), 0);
    },

    getCartTotal: () => {
      const items = get().cart?.items || [];

      return items.reduce((total, item) => {
        const price = item.price || 0;

        return total + price * (item.quantity || 0);
      }, 0);
    },

    isInCart: (productId) => {
      const items = get().cart?.items || [];

      return items.some((item) => {
        const itemId = item.product?._id || item.product;

        return itemId === productId;
      });
    },

    getProductQuantity: (productId) => {
      const items = get().cart?.items || [];

      const item = items.find((item) => {
        const itemId = item.product?._id || item.product;

        return itemId === productId;
      });

      return item ? item.quantity : 0;
    },

    clearError: () => {
      set({ error: null });
    },
  };
});
