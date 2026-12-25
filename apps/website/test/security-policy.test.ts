import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkoutOtpRequired,
  isPaymentVerificationPayloadComplete,
  privateRequestInit,
} from '../lib/security/request-policy.ts';

test('private requests always use cookie credentials and no-store caching', () => {
  const result = privateRequestInit({ method: 'GET', headers: { Accept: 'application/json' } });
  assert.equal(result.credentials, 'include');
  assert.equal(result.cache, 'no-store');
  assert.equal(result.method, 'GET');
});

test('guest checkout requires OTP only after auth bootstrap completes', () => {
  assert.equal(checkoutOtpRequired(true, false, false), false);
  assert.equal(checkoutOtpRequired(true, true, false), true);
  assert.equal(checkoutOtpRequired(true, true, true), false);
  assert.equal(checkoutOtpRequired(false, true, false), false);
});

test('payment verification requires the backend verification tuple', () => {
  const complete = {
    orderId: 'order-1',
    razorpay_payment_id: 'pay-1',
    razorpay_order_id: 'rzp-order-1',
    razorpay_signature: 'signature',
  };
  assert.equal(isPaymentVerificationPayloadComplete(complete), true);
  assert.equal(isPaymentVerificationPayloadComplete({ ...complete, razorpay_signature: '' }), false);
  assert.equal(isPaymentVerificationPayloadComplete({ ...complete, orderId: 12 }), false);
});
