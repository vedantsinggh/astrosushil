import { CHECKOUT_OTP_ENABLED } from "../config/features";
import { useAuthStore } from "../store/useAuthStore";
import { useGuestCartStore } from "../store/useGuestCartStore";
import { useCartStore } from "../store/useCartStore";
import { transferGuestCart } from "./checkout-api";

let inFlight = false;

export async function completeGuestCartTransfer() {
  if (!CHECKOUT_OTP_ENABLED) {
    throw new Error("Guest checkout disabled");
  }

  if (inFlight) {
    throw new Error("Cart transfer already processing");
  }

  const auth = useAuthStore.getState();
  const userId = auth.user?.id ?? auth.user?._id;

  if (!auth.authInitialized || !auth.isAuthenticated || !userId) {
    throw new Error("Customer verification required");
  }

  inFlight = true;

  try {
    const guestCart = useGuestCartStore.getState();

    if (!guestCart.items.length && !guestCart.pendingTransfer) {
      return { success: true };
    }

    const pending = guestCart.prepareTransfer(userId);

    await transferGuestCart(
      pending.transferKey,
      pending.items,
      pending.userId
    );

    const currentAuth = useAuthStore.getState();
    const currentUserId =
      currentAuth.user?.id ?? currentAuth.user?._id;

    if (!currentAuth.isAuthenticated || currentUserId !== userId) {
      throw new Error("Customer session changed");
    }

    const confirmed = useGuestCartStore
      .getState()
      .confirmTransfer(userId, pending.transferKey);

    if (!confirmed) {
      throw new Error("Unable to confirm cart transfer");
    }

    const refreshed = await useCartStore
      .getState()
      .getCartItems();

    if (!refreshed.success) {
      return {
        success: true,
        refreshRequired: true,
      };
    }

    return { success: true };
  } finally {
    inFlight = false;
  }
}
