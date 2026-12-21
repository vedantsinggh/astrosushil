import {
  hasDistinctCheckoutOwners,
  conflictingCheckoutOtpChannel,
} from './checkout-auto-contact';

import {
  AuthenticationError,
  NotFoundError,
  ValidationError,
  RateLimitError,
  AppError,
} from '../../errors/app-error';
import { config } from '../../config';

import {
  normalizePhoneNumber,
  isValidE164,
} from '../../utils/phone';
import {
  otpDeliveryService,
  otpSendLimiter,
} from '../../services/messaging/otp-delivery.service';
import {
  createCheckoutId,
  generateCheckoutOtp,
  hashCheckoutOtp,
  type CheckoutOtpChannel,
} from './checkout-otp.security';
import { checkoutOtpStore } from './checkout-otp.store';
import {
  getCheckoutIntent,
  getAllowedCheckoutChannels,
} from './checkout-intent.service';

import { assertCheckoutVerifyAllowed } from './checkout-otp-limit';


export const checkoutOtpService = {
  createId(): string {
    return createCheckoutId();
  },

  normalizeIdentifier(
    channel: CheckoutOtpChannel,
    value: string,
  ): string {
    if (channel === 'PHONE') {
      const phone = normalizePhoneNumber(value);
      if (!isValidE164(phone)) {
        throw new ValidationError('Invalid mobile number');
      }
      return phone;
    }

    const email = value.trim().toLowerCase();

    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      throw new ValidationError('Invalid email address');
    }

    return email;
  },

  async verify(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    value: string,
    otp: string,
    ip: string,
  ) {
    if (!config.CHECKOUT_OTP_ENABLED) {
      throw new NotFoundError();
    }

    if (
      !/^[a-f0-9]{64}$/.test(checkoutId) ||
      !/^\d{6}$/.test(otp)
    ) {
      throw new AuthenticationError(
        'Invalid verification code.',
      );
    }

    const identifier = this.normalizeIdentifier(
      channel,
      value,
    );

    const intent = await getCheckoutIntent(checkoutId);

    const allowedChannels =
      await getAllowedCheckoutChannels(checkoutId);

    if (!allowedChannels.includes(channel)) {
      throw new AuthenticationError(
        'Verification method unavailable. Please restart checkout.',
      );
    }

    const expectedIdentifier = channel === 'PHONE'
      ? intent.phoneNumber
      : intent.email;

    if (!expectedIdentifier ||
        identifier !== expectedIdentifier) {
      throw new AuthenticationError(
        'Checkout details changed. Please restart verification.',
      );
    }


    await assertCheckoutVerifyAllowed(identifier, ip);

    const result = await checkoutOtpStore.verify(
      checkoutId,
      channel,
      identifier,
      hashCheckoutOtp(
        checkoutId,
        channel,
        identifier,
        otp,
      ),
    );

    if (result !== 'VERIFIED') {
      throw new AuthenticationError(
        'Invalid or expired verification code.',
      );
    }

    return {
      success: true,
      verified: true,
      channel,
    };
  },

  async prepare(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    value: string,
    ip: string,
  ) {
    if (!config.CHECKOUT_OTP_ENABLED) {
      throw new NotFoundError();
    }

    if (!/^[a-f0-9]{64}$/.test(checkoutId)) {
      throw new AuthenticationError('Invalid checkout session');
    }

    const identifier = this.normalizeIdentifier(
      channel,
      value,
    );

    const intent = await getCheckoutIntent(checkoutId);

    const allowedChannels =
      await getAllowedCheckoutChannels(checkoutId);

    if (!allowedChannels.includes(channel)) {
      throw new AuthenticationError(
        'Verification method unavailable. Please restart checkout.',
      );
    }

    const expectedIdentifier = channel === 'PHONE'
      ? intent.phoneNumber
      : intent.email;

    if (!expectedIdentifier ||
        identifier !== expectedIdentifier) {
      throw new AuthenticationError(
        'Checkout details changed. Please restart verification.',
      );
    }


    const allowance = await otpSendLimiter.consume({
      identifier,
      ip,
    });

    if (!allowance.allowed) {
      throw new RateLimitError('Too many OTP requests');
    }

    const otpOwnerIntent = await getCheckoutIntent(checkoutId);
    let otp = generateCheckoutOtp();
    if (otpOwnerIntent.automatic && hasDistinctCheckoutOwners(otpOwnerIntent)) {
      while (conflictingCheckoutOtpChannel(otp) !== channel) {
        otp = generateCheckoutOtp();
      }
    }

    const saved = await checkoutOtpStore.save(
      checkoutId,
      channel,
      identifier,
      hashCheckoutOtp(
        checkoutId,
        channel,
        identifier,
        otp,
      ),
    );

    if (!saved) {
      await otpSendLimiter.release(allowance);
      throw new RateLimitError('Please wait before requesting another OTP');
    }

    const hash = hashCheckoutOtp(
      checkoutId,
      channel,
      identifier,
      otp,
    );

    try {
      const delivered = channel === 'PHONE'
        ? (await otpDeliveryService.sendPhoneOtp({
            phone: identifier,
            otp,
            purpose: 'login',
          })).delivered
        : (await otpDeliveryService.sendEmailOtp({
            email: identifier,
            otp,
            expiryMinutes: 10,
          })).ok;

      if (!delivered) {
        throw new Error('OTP delivery failed');
      }

      const marked = await checkoutOtpStore.markDelivered(
        checkoutId,
        channel,
        hash,
      );

      if (!marked) {
        throw new Error('OTP session expired');
      }

    } catch {
      await checkoutOtpStore.invalidate(
        checkoutId,
        channel,
        hash,
      );
      throw new AppError(
        'Unable to send OTP. Please try again later.',
        503,
        'OTP_DELIVERY_FAILED',
      );
    }

    return {
      success: true,
      expiresIn: 600,
      resendAfter: 60,
    };
  },
};
