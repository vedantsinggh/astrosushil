import { config } from '../../config';
import { prisma } from '../../services/prisma.service';

import { nativeRedisClient } from '../../services/redis-client';
import {
  AuthenticationError,
  NotFoundError,
  ValidationError,
} from '../../errors/app-error';
import { checkoutOtpService } from './checkout-otp.service';

import { resolveAutomaticCheckoutContact } from './checkout-auto-contact';

const TTL_SECONDS = 1800;

const keyFor = (id: string) =>
  `checkout:intent:v1:${id}`;

export async function createCheckoutIntent(input: {
  phoneNumber?: string;
  email?: string;
  fullName: string;
  channel: 'PHONE' | 'EMAIL' | 'AUTO';
}) {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  const fullName = input.fullName.trim();

  if (!fullName || fullName.length > 150) {
    throw new ValidationError('Invalid customer name');
  }

  const normalizeContact = (
    channel: 'PHONE' | 'EMAIL',
    value?: string,
  ): string => {
    if (!value?.trim()) return '';

    try {
      return checkoutOtpService.normalizeIdentifier(
        channel, value,
      );
    } catch (error) {
      if (
        input.channel === 'AUTO' ||
        channel === input.channel ||
        !(error instanceof ValidationError)
      ) {
        throw error;
      }

      return '';
    }
  };

  const phoneNumber = normalizeContact(
    'PHONE', input.phoneNumber,
  );

  const email = normalizeContact(
    'EMAIL', input.email,
  );

  if (input.channel === 'PHONE' && !phoneNumber) {
    throw new ValidationError('Mobile number is required.');
  }

  if (input.channel === 'EMAIL' && !email) {
    throw new ValidationError('Email address is required.');
  }

  const checkoutId = checkoutOtpService.createId();

  const existing = phoneNumber
    ? await prisma.user.findUnique({
        where: { phoneNumber },
        select: { id: true },
      })
    : null;

  const emailUsers = email
    ? await prisma.user.findMany({
        where: {
          email: {
            equals: email,
            mode: 'insensitive',
          },
        },
        select: { id: true },
        take: 2,
      })
    : [];

  const automatic = input.channel === 'AUTO'
    ? await resolveAutomaticCheckoutContact({
        phoneNumber,
        email,
      })
    : null;

  const channel = automatic?.channel ??
    (input.channel === 'PHONE' ? 'PHONE' : 'EMAIL');

  const intent = {
    channel,
    automatic: input.channel === 'AUTO',
    allowPhone: automatic?.allowPhone ?? (channel === 'PHONE'),
    allowEmail: automatic?.allowEmail ?? (channel === 'EMAIL'),
    expectedEmailUserIds: automatic
      ? automatic.emailUserIds
      : emailUsers.map(user => user.id).sort(),
    expectedPhoneUserId: automatic
      ? automatic.phoneUserId
      : existing?.id ?? null,
    phoneNumber,
    email,
    fullName,
  };

  const result = await nativeRedisClient.eval(
    `
    return redis.call(
      'SET', KEYS[1], ARGV[1],
      'EX', ARGV[2], 'NX'
    )
    `,
    1,
    keyFor(checkoutId),
    JSON.stringify(intent),
    TTL_SECONDS,
  );

  if (result !== 'OK') {
    throw new Error('Unable to create checkout session');
  }

  return {
    checkoutId,
    expiresIn: TTL_SECONDS,
    channel,
  };
}

export async function saveResolvedCheckoutCustomer(
  checkoutId: string,
  customerId: string,
): Promise<void> {
  const result = await nativeRedisClient.eval(
    `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return 0 end

    local intent = cjson.decode(raw)

    if intent.resolvedCustomerId
      and intent.resolvedCustomerId ~= ARGV[1] then
      return -1
    end

    if intent.resolvedCustomerId == ARGV[1] then
      return 1
    end

    if string.sub(raw, -1) ~= '}' then
      return 0
    end

    local updated = string.sub(raw, 1, -2)
      .. ',"resolvedCustomerId":'
      .. cjson.encode(ARGV[1])
      .. '}'

    redis.call('SET', KEYS[1], updated, 'KEEPTTL')
    return 1
    `,
    1,
    keyFor(checkoutId),
    customerId,
  );

  if (Number(result) !== 1) {
    throw new AuthenticationError(
      'Checkout recovery could not be saved. Please retry.',
    );
  }
}

export async function getCheckoutIntent(
  checkoutId: string,
) {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  if (!/^[a-f0-9]{64}$/.test(checkoutId)) {
    throw new AuthenticationError(
      'Invalid checkout session',
    );
  }

  const raw = await nativeRedisClient.get(
    keyFor(checkoutId),
  );

  if (!raw) {
    throw new AuthenticationError(
      'Checkout session expired',
    );
  }

  try {
    const intent = JSON.parse(raw);

    if (
      !intent ||
      (intent.channel !== 'PHONE' && intent.channel !== 'EMAIL') ||
      typeof intent.phoneNumber !== 'string' ||
      typeof intent.email !== 'string' ||
      typeof intent.fullName !== 'string' ||
      !intent.fullName.trim() ||
      intent.fullName.length > 150 ||
      (intent.expectedPhoneUserId !== null &&
        typeof intent.expectedPhoneUserId !== 'string') ||
      !Array.isArray(intent.expectedEmailUserIds) ||
      intent.expectedEmailUserIds.length > 2 ||
      !intent.expectedEmailUserIds.every(
        (id: unknown) => typeof id === 'string',
      ) ||
      (intent.resolvedCustomerId !== undefined &&
        typeof intent.resolvedCustomerId !== 'string') ||
      (intent.channel === 'PHONE' && !intent.phoneNumber) ||
      (intent.channel === 'EMAIL' && !intent.email)
    ) {
      throw new Error('Invalid checkout intent');
    }

    return intent as {
      channel: 'PHONE' | 'EMAIL';
      automatic?: boolean;
      verifiedChannel?: 'PHONE' | 'EMAIL';
      allowPhone?: boolean;
      allowEmail?: boolean;
      expectedPhoneUserId: string | null;
      resolvedCustomerId?: string;
      expectedEmailUserIds: string[];
      phoneNumber: string;
      email: string;
      fullName: string;
    };
  } catch {
    throw new AuthenticationError(
      'Invalid checkout session. Please restart checkout.',
    );
  }
}


export async function getAllowedCheckoutChannels(
  checkoutId: string,
): Promise<Array<'PHONE' | 'EMAIL'>> {
  const intent = await getCheckoutIntent(checkoutId);

  if (!intent.automatic) {
    return [intent.channel];
  }

  const current = await resolveAutomaticCheckoutContact({
    phoneNumber: intent.phoneNumber,
    email: intent.email,
  });

  if (
    current.phoneUserId !== intent.expectedPhoneUserId ||
    JSON.stringify(current.emailUserIds) !==
      JSON.stringify(intent.expectedEmailUserIds)
  ) {
    throw new AuthenticationError(
      'Checkout details changed. Please restart verification.',
    );
  }

  const channels: Array<'PHONE' | 'EMAIL'> = [];

  if (
    intent.allowPhone === true &&
    current.allowPhone &&
    intent.phoneNumber
  ) {
    channels.push('PHONE');
  }

  if (
    intent.allowEmail === true &&
    current.allowEmail &&
    intent.email
  ) {
    channels.push('EMAIL');
  }

  if (!channels.length) {
    throw new AuthenticationError(
      'Customer verification required.',
    );
  }

  return channels;
}


export async function bindVerifiedCheckoutChannel(
  checkoutId: string,
  channel: 'PHONE' | 'EMAIL',
): Promise<void> {
  const result = await nativeRedisClient.eval(
    `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return 0 end

    local intent = cjson.decode(raw)

    if intent.automatic ~= true then return 0 end

    if intent.resolvedCustomerId then return 0 end

    if intent.verifiedChannel then
      if intent.verifiedChannel == ARGV[1] then
        return 1
      end
      return 0
    end

    local identifier

    if ARGV[1] == 'PHONE' then
      if intent.allowPhone ~= true then return 0 end
      identifier = intent.phoneNumber
    elseif ARGV[1] == 'EMAIL' then
      if intent.allowEmail ~= true then return 0 end
      identifier = intent.email
    else
      return 0
    end

    if not identifier or identifier == '' then
      return 0
    end

    if redis.call('HGET', KEYS[2], 'verified') ~= '1'
      or redis.call('HGET', KEYS[2], 'used') ~= '1'
      or redis.call('HGET', KEYS[2], 'identifier') ~= identifier then
      return 0
    end

    local updated = string.sub(raw, 1, -2)
      .. ',"verifiedChannel":'
      .. cjson.encode(ARGV[1])
      .. '}'

    redis.call('SET', KEYS[1], updated, 'KEEPTTL')

    redis.call('DEL', KEYS[3])
    return 1
    `,
    3,
    keyFor(checkoutId),
    'checkout:otp:v1:' + checkoutId + ':' + channel,
    'checkout:otp:v1:' + checkoutId + ':' +
      (channel === 'PHONE' ? 'EMAIL' : 'PHONE'),
    channel,
  );

  if (Number(result) !== 1) {
    throw new AuthenticationError(
      'Checkout verification could not be confirmed.',
    );
  }
}
