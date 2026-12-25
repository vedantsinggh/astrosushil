import test from 'node:test';
import assert from 'node:assert/strict';
import { isCartView, isRazorpayVerificationPayload } from '../src/types/commerce.ts';

test('cart quote contract requires a non-empty item list shape with integer quantities', () => {
  assert.equal(
    isCartView({ items: [{ product: 'p-1', quantity: 2, price: 1250 }], totalAmount: 1250 }),
    true,
  );
  assert.equal(isCartView({ items: [{ product: 'p-1', quantity: 0 }] }), false);
  assert.equal(isCartView({ items: [{ product: 'p-1', quantity: '2' }] }), false);
});

test('Razorpay verification contract requires the backend tuple', () => {
  assert.equal(
    isRazorpayVerificationPayload({
      orderId: 'o-1',
      razorpay_payment_id: 'p-1',
      razorpay_order_id: 'r-1',
      razorpay_signature: 'sig',
    }),
    true,
  );
  assert.equal(
    isRazorpayVerificationPayload({ orderId: 'o-1', razorpay_payment_id: 'p-1', razorpay_order_id: 'r-1' }),
    false,
  );
});
