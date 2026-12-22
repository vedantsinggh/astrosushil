import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { CHECKOUT_OTP_ENABLED } from "../config/features";

const MAX_QUANTITY = 50;
const MAX_LINES = 50;

const sameLine = (item, productId, variantId) =>
  item.productId === productId &&
  (item.variantId || null) === (variantId || null);

export const useGuestCartStore = create(
  persist(
    (set, get) => ({
      items: [],
      pendingTransfer: null,

      prepareTransfer: (userId) => {
        if (!CHECKOUT_OTP_ENABLED || !userId) {
          throw new Error("Customer verification required");
        }

        const pending = get().pendingTransfer;

        if (pending) {
          if (pending.userId !== userId) {
            throw new Error("Cart transfer belongs to another account");
          }

          return pending;
        }

        if (!get().items.length) {
          throw new Error("Guest cart is empty");
        }

        const transfer = {
          userId,
          transferKey: crypto.randomUUID(),
          items: get().items.map(item => ({ ...item })),
        };

        set({ pendingTransfer: transfer });

        return transfer;
      },

      confirmTransfer: (userId, transferKey) => {
        const pending = get().pendingTransfer;

        if (
          !pending ||
          pending.userId !== userId ||
          pending.transferKey !== transferKey
        ) {
          return false;
        }

        set({ items: [], pendingTransfer: null });

        return true;
      },

      addItem: (input) => {
        if (get().pendingTransfer) {
          return {
            success: false,
            error: "Complete pending cart transfer first",
          };
        }
        if (!CHECKOUT_OTP_ENABLED) {
          return { success: false, error: "Guest checkout disabled" };
        }

        const productId = input?.productId;
        const variantId = input?.variantId || null;
        const quantity = input?.quantity ?? 1;

        if (
          typeof productId !== "string" ||
          !productId.trim() ||
          productId.length > 300 ||
          (variantId !== null &&
            (typeof variantId !== "string" ||
              variantId.length > 100)) ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QUANTITY
        ) {
          return { success: false, error: "Invalid cart item" };
        }

        const items = get().items;
        const existing = items.find((item) =>
          sameLine(item, productId, variantId)
        );

        if (existing) {
          const nextQuantity = existing.quantity + quantity;

          if (nextQuantity > MAX_QUANTITY) {
            return { success: false, error: "Quantity limit reached" };
          }

          set({
            items: items.map((item) =>
              sameLine(item, productId, variantId)
                ? { ...item, quantity: nextQuantity }
                : item
            ),
          });
        } else {
          if (items.length >= MAX_LINES) {
            return { success: false, error: "Cart limit reached" };
          }

          set({
            items: [...items, { productId, variantId, quantity }],
          });
        }

        return { success: true };
      },

      updateQuantity: (productId, variantId, quantity) => {
        if (get().pendingTransfer) return false;
        if (!CHECKOUT_OTP_ENABLED) return false;

        if (
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QUANTITY
        ) {
          return false;
        }

        set({
          items: get().items.map((item) =>
            sameLine(item, productId, variantId)
              ? { ...item, quantity }
              : item
          ),
        });

        return true;
      },

      removeItem: (productId, variantId) => {
        if (get().pendingTransfer) return;
        if (!CHECKOUT_OTP_ENABLED) return;

        set({
          items: get().items.filter(
            (item) => !sameLine(item, productId, variantId)
          ),
        });
      },

      getItemCount: () =>
        get().items.reduce((sum, item) => sum + item.quantity, 0),

      clearCart: () => {
        if (get().pendingTransfer) return;
        set({ items: [] });
      },
    }),
    {
      name: "astro-guest-cart-v1",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({
        items: state.items,
        pendingTransfer: state.pendingTransfer,
      }),
    }
  )
);
