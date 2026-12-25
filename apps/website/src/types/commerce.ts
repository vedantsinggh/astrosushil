export type CommerceCurrency = 'INR' | string;

export type CartLineProblem = 'PRODUCT_UNAVAILABLE' | 'VARIANT_UNAVAILABLE' | 'OUT_OF_STOCK';

export interface CartItemView {
  product?: string | Record<string, unknown> | null;
  slug?: string | null;
  variantId?: string | null;
  variantName?: string | null;
  name?: string | null;
  thumbnail?: string | null;
  productType?: string | null;
  quantity: number;
  price?: number | null;
  mrp?: number | null;
  total?: number | null;
  discount?: number;
  taxRate?: number;
  taxType?: 'inclusive' | 'exclusive';
  taxAmount?: number;
  available?: boolean;
  inStock?: boolean;
  problem?: CartLineProblem | null;
  guestSource?: { productId: string; variantId: string | null };
}

export interface CartView {
  id?: string | null;
  items: CartItemView[];
  subTotal?: number;
  discount?: number;
  couponCode?: string | null;
  appliedCoupon?: string | null;
  couponError?: { reason?: string; message?: string } | null;
  shipping?: number;
  freeShipping?: boolean;
  tax?: number;
  taxIncluded?: number;
  totalAmount?: number;
  currency?: CommerceCurrency;
  requiresShipping?: boolean;
  canCheckout?: boolean;
}

export interface CartAddress {
  id?: string;
  _id?: string;
  fullName?: string;
  phone?: string;
  phoneNumber?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  postalCode?: string;
  type?: string;
  countryCode?: string;
  isDefault?: boolean;
  [key: string]: unknown;
}

export interface CheckoutCreateOrderInput {
  paymentMethod: 'razorpay' | 'cod';
  addressId?: string | null;
  currency?: CommerceCurrency;
  currencyRate?: number;
  name?: string;
  userDetails?: { name?: string; email?: string; phone?: string };
}

export interface RazorpayVerificationPayload {
  orderId: string;
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export function isRazorpayVerificationPayload(value: unknown): value is RazorpayVerificationPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Record<string, unknown>;
  return ['orderId', 'razorpay_payment_id', 'razorpay_order_id', 'razorpay_signature'].every(
    (key) => typeof payload[key] === 'string' && payload[key] !== '',
  );
}

export function isCartView(value: unknown): value is CartView {
  if (!value || typeof value !== 'object') return false;
  const cart = value as Record<string, unknown>;
  return (
    Array.isArray(cart.items) &&
    cart.items.every((item) => {
      if (!item || typeof item !== 'object') return false;
      const line = item as Record<string, unknown>;
      return typeof line.quantity === 'number' && Number.isInteger(line.quantity) && line.quantity > 0;
    })
  );
}
