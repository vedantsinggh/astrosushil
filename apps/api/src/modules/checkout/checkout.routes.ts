import {
  hasDistinctCheckoutOwners,
  conflictingCheckoutOtpChannel,
} from './checkout-auto-contact';

import {
  guestCartQuoteSchema,
  quoteGuestCart,
} from './guest-cart-quote.service';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assertAutomaticCheckoutAttemptAllowed } from './checkout-otp-limit';
import { authService } from '../auth/auth.service';
import { setBrowserSessionCookies } from '../auth/auth-cookies';
import { checkoutCompleteSchema } from './checkout.schemas';
import {
  completeCheckoutVerification,
  finalizeCheckoutVerification,
} from './checkout-verification.service';

import { config } from '../../config';
import { AuthenticationError } from '../../errors/app-error';

const CHECKOUT_COOKIE = 'astro_checkout';

import { assertCheckoutRequest } from './checkout-guard';
import {
  createCheckoutSchema,
  checkoutSendOtpSchema,
  checkoutVerifyOtpSchema,
} from './checkout.schemas';
import {
  createCheckoutIntent,
  getCheckoutIntent,
  getAllowedCheckoutChannels,
  bindVerifiedCheckoutChannel,
} from './checkout-intent.service';
import { checkoutOtpService } from './checkout-otp.service';
import {
  acquireCheckoutCompletion,
  releaseCheckoutCompletion,
} from './checkout-completion-lock';

export async function checkoutRoutes(
  fastify: FastifyInstance,
) {
  fastify.addHook('onRequest', async (request) => {
    assertCheckoutRequest(request);
  });

  fastify.post('/cart-quote', {
    config: {
      rateLimit: { max: 20, timeWindow: '1 minute' },
    },
  }, async (request, reply) => {
    const input = guestCartQuoteSchema.parse(request.body);
    const result = await quoteGuestCart(input);

    return reply
      .header('Cache-Control', 'no-store')
      .send({
        success: true,
        data: result,
      });
  });

  fastify.post('/start', {
    config: {
      rateLimit: { max: 10, timeWindow: '1 minute' },
    },
    handler: async (request, reply) => {
      const input = createCheckoutSchema.parse(request.body);
      const result = await createCheckoutIntent(input);

      reply.setCookie(
        CHECKOUT_COOKIE,
        result.checkoutId,
        {
          httpOnly: true,
          secure: config.AUTH_COOKIE_SECURE,
          sameSite: 'strict',
          path: '/api/v1/checkout',
          maxAge: 1800,
        },
      );


      return reply
        .header('Cache-Control', 'no-store')
        .status(201)
        .send(result);
    },
  });

  fastify.post('/send-otp', async (request, reply) => {
    const input = checkoutSendOtpSchema.parse(request.body);
    if (
      request.cookies?.[CHECKOUT_COOKIE] !== input.checkoutId
    ) {
      throw new AuthenticationError(
        'Checkout session expired. Please restart verification.',
      );
    }

    const intent = await getCheckoutIntent(input.checkoutId);

    if (intent.automatic) {
      throw new AuthenticationError(
        'Use automatic checkout verification.',
      );
    }

    const identifier = input.channel === 'PHONE'
      ? intent.phoneNumber
      : intent.email;

    const result = await checkoutOtpService.prepare(
      input.checkoutId,
      input.channel,
      identifier,
      request.ip,
    );

    return reply
      .header('Cache-Control', 'no-store')
      .send(result);
  });

  fastify.post('/send-auto-otp', {
    config: {
      rateLimit: { max: 5, timeWindow: '1 minute' },
    },
  }, async (request, reply) => {
    const input = checkoutCompleteSchema.parse(request.body);

    if (
      request.cookies?.[CHECKOUT_COOKIE] !== input.checkoutId
    ) {
      throw new AuthenticationError(
        'Checkout session expired. Please restart verification.',
      );
    }

    const intent = await getCheckoutIntent(input.checkoutId);

    if (
      !intent.automatic ||
      intent.resolvedCustomerId ||
      intent.verifiedChannel
    ) {
      throw new AuthenticationError(
        'Please restart checkout verification.',
      );
    }

    const channels = await getAllowedCheckoutChannels(
      input.checkoutId,
    );

    const results = await Promise.allSettled(
      channels.map(channel =>
        checkoutOtpService.prepare(
          input.checkoutId,
          channel,
          channel === 'PHONE'
            ? intent.phoneNumber
            : intent.email,
          request.ip,
        ),
      ),
    );

    if (!results.some(result => result.status === 'fulfilled')) {
      return reply
        .header('Cache-Control', 'no-store')
        .status(503)
        .send({
          success: false,
          message: 'Unable to send OTP. Please wait and try again.',
        });
    }

    return reply
      .header('Cache-Control', 'no-store')
      .send({
        success: true,
        expiresIn: 600,
        resendAfter: 60,
      });
  });

  fastify.post('/verify-otp', async (request, reply) => {
    const input = checkoutVerifyOtpSchema.parse(request.body);
    if (
      request.cookies?.[CHECKOUT_COOKIE] !== input.checkoutId
    ) {
      throw new AuthenticationError(
        'Checkout session expired. Please restart verification.',
      );
    }

    const intent = await getCheckoutIntent(input.checkoutId);

    if (intent.automatic) {
      throw new AuthenticationError(
        'Use automatic checkout verification.',
      );
    }

    const identifier = input.channel === 'PHONE'
      ? intent.phoneNumber
      : intent.email;

    const result = await checkoutOtpService.verify(
      input.checkoutId,
      input.channel,
      identifier,
      input.otp,
      request.ip,
    );

    return reply
      .header('Cache-Control', 'no-store')
      .send(result);
  });

  fastify.post('/verify-auto-otp', {
    config: {
      rateLimit: { max: 10, timeWindow: '1 minute' },
    },
  }, async (request, reply) => {
    const input = z.object({
      checkoutId: z.string().regex(/^[a-f0-9]{64}$/),
      otp: z.string().regex(/^\d{6}$/),
    }).strict().parse(request.body);

    if (
      request.cookies?.[CHECKOUT_COOKIE] !== input.checkoutId
    ) {
      throw new AuthenticationError(
        'Checkout session expired.',
      );
    }

    const intent = await getCheckoutIntent(input.checkoutId);

    if (
      !intent.automatic ||
      intent.resolvedCustomerId ||
      intent.verifiedChannel
    ) {
      throw new AuthenticationError(
        'Checkout verification unavailable.',
      );
    }

    const channels = await getAllowedCheckoutChannels(
      input.checkoutId,
    );

    await assertAutomaticCheckoutAttemptAllowed(
      input.checkoutId,
    );

    const candidates = hasDistinctCheckoutOwners(intent)
      ? channels.filter(
          channel => channel === conflictingCheckoutOtpChannel(input.otp),
        )
      : channels;

    for (const channel of candidates) {
      const identifier = channel === 'PHONE'
        ? intent.phoneNumber
        : intent.email;

      try {
        await checkoutOtpService.verify(
          input.checkoutId,
          channel,
          identifier,
          input.otp,
          request.ip,
        );
      } catch (error) {
        if (error instanceof AuthenticationError) {
          continue;
        }
        throw error;
      }

      await bindVerifiedCheckoutChannel(
        input.checkoutId,
        channel,
      );

      return reply
        .header('Cache-Control', 'no-store')
        .send({
          success: true,
          verified: true,
        });
    }

    throw new AuthenticationError(
      'Invalid or expired verification code.',
    );
  });

  fastify.post('/complete', async (request, reply) => {
    const input = checkoutCompleteSchema.parse(request.body);

    if (
      request.cookies?.[CHECKOUT_COOKIE] !== input.checkoutId
    ) {
      throw new AuthenticationError(
        'Checkout session expired.',
      );
    }

    const lockToken = await acquireCheckoutCompletion(
      input.checkoutId,
    );

    try {
      const intent = await getCheckoutIntent(input.checkoutId);

      const customer = await completeCheckoutVerification({
        checkoutId: input.checkoutId,
        phoneNumber: intent.phoneNumber,
        email: intent.email || undefined,
        fullName: intent.fullName,
      });

      const verifiedChannel = intent.automatic
        ? intent.verifiedChannel
        : intent.channel;

      if (
        verifiedChannel !== 'PHONE' &&
        verifiedChannel !== 'EMAIL'
      ) {
        throw new AuthenticationError(
          'Customer verification required.',
        );
      }

      const result = await authService.issueCheckoutSession(
        customer.id,
        verifiedChannel,
        verifiedChannel === 'PHONE'
          ? intent.phoneNumber
          : intent.email,
        (payload) =>
          (fastify as any).jwt.sign(payload),
      );

      await finalizeCheckoutVerification(
        input.checkoutId,
        customer.id,
        lockToken,
      );

      const csrfToken = setBrowserSessionCookies(
        reply,
        request,
        result.tokens,
        'user',
      );

      if (!csrfToken) {
        throw new AuthenticationError(
          'Unable to establish customer session.',
        );
      }

      reply.clearCookie(CHECKOUT_COOKIE, {
        path: '/api/v1/checkout',
        httpOnly: true,
        secure: config.AUTH_COOKIE_SECURE,
        sameSite: 'strict',
      });

      return reply
        .header('Cache-Control', 'no-store')
        .send({
          success: true,
          user: result.user,
          csrfToken,
        });
    } finally {
      await releaseCheckoutCompletion(
        input.checkoutId,
        lockToken,
      ).catch(() => {
        request.log.warn('Checkout completion lock release failed');
      });
    }
  });
}
