import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { CHECKOUT_OTP_ENABLED } from '../config/features';

const MAX_QUANTITY = 50;
const MAX_LINES = 50;

export interface GuestCartItem {
  productId: string;
  variantId: string | null;
  quantity: number;
}

interface PendingTransfer {
  userId: string;
  transferKey: string;
  items: GuestCartItem[];
}

interface AddItemInput {
  productId?: unknown;
  variantId?: unknown;
  quantity?: unknown;
}

interface GuestCartResult {
  success: boolean;
  error?: string;
}

export interface GuestCartState {
  items: GuestCartItem[];
  pendingTransfer: PendingTransfer | null;
  prepareTransfer: (userId: string) => PendingTransfer;
  confirmTransfer: (userId: string, transferKey: string) => boolean;
  addItem: (input: AddItemInput) => GuestCartResult;
  updateQuantity: (productId: string, variantId: string | null, quantity: number) => boolean;
  removeItem: (productId: string, variantId: string | null) => void;
  getItemCount: () => number;
  clearCart: () => void;
}

const sameLine = (item: GuestCartItem, productId: string, variantId: string | null) =>
  item.productId === productId && (item.variantId || null) === (variantId || null);

export const useGuestCartStore = create<GuestCartState>()(
  persist(
    (set, get) => ({
      items: [],
      pendingTransfer: null,

      prepareTransfer: (userId) => {
        if (!CHECKOUT_OTP_ENABLED || !userId) throw new Error('Customer verification required');
        const pending = get().pendingTransfer;
        if (pending) {
          if (pending.userId !== userId) throw new Error('Cart transfer belongs to another account');
          return pending;
        }
        if (!get().items.length) throw new Error('Guest cart is empty');
        const transfer: PendingTransfer = {
          userId,
          transferKey: crypto.randomUUID(),
          items: get().items.map((item) => ({ ...item })),
        };
        set({ pendingTransfer: transfer });
        return transfer;
      },

      confirmTransfer: (userId, transferKey) => {
        const pending = get().pendingTransfer;
        if (!pending || pending.userId !== userId || pending.transferKey !== transferKey) return false;
        set({ items: [], pendingTransfer: null });
        return true;
      },

      addItem: (input) => {
        if (get().pendingTransfer) return { success: false, error: 'Complete pending cart transfer first' };
        if (!CHECKOUT_OTP_ENABLED) return { success: false, error: 'Guest checkout disabled' };
        const productId = input.productId;
        const variantId = input.variantId || null;
        const quantity = input.quantity ?? 1;
        if (
          typeof productId !== 'string' ||
          !productId.trim() ||
          productId.length > 300 ||
          (variantId !== null && (typeof variantId !== 'string' || variantId.length > 100)) ||
          typeof quantity !== 'number' ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QUANTITY
        ) {
          return { success: false, error: 'Invalid cart item' };
        }
        const normalizedVariantId = typeof variantId === 'string' ? variantId : null;
        const normalizedQuantity = quantity as number;
        const items = get().items;
        const existing = items.find((item) => sameLine(item, productId, normalizedVariantId));
        if (existing) {
          const nextQuantity = existing.quantity + normalizedQuantity;
          if (nextQuantity > MAX_QUANTITY) return { success: false, error: 'Quantity limit reached' };
          set({
            items: items.map((item) =>
              sameLine(item, productId, normalizedVariantId) ? { ...item, quantity: nextQuantity } : item,
            ),
          });
        } else {
          if (items.length >= MAX_LINES) return { success: false, error: 'Cart limit reached' };
          set({
            items: [...items, { productId, variantId: normalizedVariantId, quantity: normalizedQuantity }],
          });
        }
        return { success: true };
      },

      updateQuantity: (productId, variantId, quantity) => {
        if (
          get().pendingTransfer ||
          !CHECKOUT_OTP_ENABLED ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QUANTITY
        )
          return false;
        set({
          items: get().items.map((item) =>
            sameLine(item, productId, variantId) ? { ...item, quantity } : item,
          ),
        });
        return true;
      },

      removeItem: (productId, variantId) => {
        if (get().pendingTransfer || !CHECKOUT_OTP_ENABLED) return;
        set({ items: get().items.filter((item) => !sameLine(item, productId, variantId)) });
      },

      getItemCount: () => get().items.reduce((sum, item) => sum + item.quantity, 0),
      clearCart: () => {
        if (!get().pendingTransfer) set({ items: [] });
      },
    }),
    {
      name: 'astro-guest-cart-v1',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ items: state.items, pendingTransfer: state.pendingTransfer }),
    },
  ),
);
