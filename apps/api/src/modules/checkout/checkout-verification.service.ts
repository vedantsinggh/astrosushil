import { config } from '../../config';
import { prisma } from '../../services/prisma.service';

import { nativeRedisClient } from '../../services/redis-client';
import {
  AuthenticationError,
  NotFoundError,
} from '../../errors/app-error';
import { resolveCheckoutCustomer } from './checkout-customer.service';
import {
  getCheckoutIntent,
  saveResolvedCheckoutCustomer,
} from './checkout-intent.service';


const CLAIM_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 0 then
  return 0
end

if redis.call('HGET', KEYS[1], 'used') ~= '1'
or redis.call('HGET', KEYS[1], 'verified') ~= '1'
or redis.call('HGET', KEYS[1], 'identifier') ~= ARGV[1] then
  return 0
end

return 1
`;

export async function completeCheckoutVerification(input: {
  checkoutId: string;
  phoneNumber: string;
  email?: string;
  fullName: string;
}) {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  if (!/^[a-f0-9]{64}$/.test(input.checkoutId)) {
    throw new AuthenticationError('Invalid checkout session');
  }

  const intent = await getCheckoutIntent(input.checkoutId);

  const channel = intent.automatic
    ? intent.verifiedChannel
    : intent.channel;

  if (channel !== 'PHONE' && channel !== 'EMAIL') {
    throw new AuthenticationError(
      'Please restart checkout verification.',
    );
  }

  const identifier = channel === 'PHONE'
    ? intent.phoneNumber
    : intent.email;

  if (!identifier) {
    throw new AuthenticationError(
      'Customer verification required.',
    );
  }

  if (intent.resolvedCustomerId) {
    const recovered = await prisma.user.findUnique({
      where: { id: intent.resolvedCustomerId },
    });

    const matches = recovered && (
      channel === 'PHONE'
        ? recovered.phoneNumber === identifier &&
          Boolean(recovered.phoneVerifiedAt)
        : recovered.email?.toLowerCase() === identifier &&
          Boolean(recovered.emailVerifiedAt)
    );

    if (!recovered || recovered.role !== 'USER' || !matches) {
      throw new AuthenticationError(
        'Checkout customer verification could not be recovered.',
      );
    }

    return recovered;
  }

  const claimed = await nativeRedisClient.eval(
    CLAIM_SCRIPT,
    2,
    `checkout:otp:v1:${input.checkoutId}:${channel}`,
    `checkout:intent:v1:${input.checkoutId}`,
    identifier,
  );

  if (Number(claimed) !== 1) {
    throw new AuthenticationError(
      'Please complete OTP verification.',
    );
  }

  const customer = await resolveCheckoutCustomer({
    channel,
    phoneNumber: intent.phoneNumber,
    email: intent.email || undefined,
    fullName: intent.fullName,
    allowDistinctAccounts: intent.automatic === true,
    expectedPhoneUserId: intent.expectedPhoneUserId,
    expectedEmailUserIds: intent.expectedEmailUserIds,
  });

  await saveResolvedCheckoutCustomer(
    input.checkoutId,
    customer.id,
  );

  return customer;
}

export async function finalizeCheckoutVerification(
  checkoutId: string,
  customerId: string,
  lockToken: string,
): Promise<void> {
  const result = await nativeRedisClient.eval(
    `
    if redis.call('GET', KEYS[4]) ~= ARGV[2] then
      return 0
    end

    local raw = redis.call('GET', KEYS[3])
    if not raw then return 0 end

    local intent = cjson.decode(raw)
    if intent.resolvedCustomerId ~= ARGV[1] then
      return 0
    end

    redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
    return 1
    `,
    4,
    `checkout:otp:v1:${checkoutId}:PHONE`,
    `checkout:otp:v1:${checkoutId}:EMAIL`,
    `checkout:intent:v1:${checkoutId}`,
    `checkout:completion:v1:${checkoutId}`,
    customerId,
    lockToken,
  );

  if (Number(result) !== 1) {
    throw new AuthenticationError(
      'Unable to finalize checkout verification. Please retry.',
    );
  }
}
