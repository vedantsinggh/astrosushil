import type { FastifyRequest } from 'fastify';
import { config } from '../../config';
import {
  AuthorizationError,
  NotFoundError,
} from '../../errors/app-error';
import {
  authScopeOf,
  isAllowedAuthOrigin,
} from '../auth/auth-cookies';

export function assertCheckoutRequest(
  request: FastifyRequest,
): void {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  if (
    authScopeOf(request) !== 'user' ||
    !isAllowedAuthOrigin(request.headers.origin)
  ) {
    throw new AuthorizationError(
      'Checkout request is not allowed.',
    );
  }
}
