import {
  randomInt,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';
import { config } from '../../config';

export const CHECKOUT_OTP_EXPIRY_SECONDS = 600;
export const CHECKOUT_OTP_RESEND_SECONDS = 60;
export const CHECKOUT_OTP_MAX_ATTEMPTS = 5;

export type CheckoutOtpChannel = 'PHONE' | 'EMAIL';

export function createCheckoutId(): string {
  return randomBytes(32).toString('hex');
}

export function generateCheckoutOtp(): string {
  return randomInt(0, 1000000)
    .toString()
    .padStart(6, '0');
}

export function hashCheckoutOtp(
  checkoutId: string,
  channel: CheckoutOtpChannel,
  identifier: string,
  otp: string,
): string {
  return createHmac('sha256', config.JWT_SECRET)
    .update(JSON.stringify([
      'checkout-otp-v1',
      checkoutId,
      channel,
      identifier,
      otp,
    ]))
    .digest('hex');
}

export function matchesCheckoutOtp(
  expectedHash: string,
  actualHash: string,
): boolean {
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) return false;
  if (!/^[a-f0-9]{64}$/.test(actualHash)) return false;

  return timingSafeEqual(
    Buffer.from(expectedHash, 'hex'),
    Buffer.from(actualHash, 'hex'),
  );
}
