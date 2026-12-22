import { nativeRedisClient } from '../../services/redis-client';
import {
  CHECKOUT_OTP_EXPIRY_SECONDS,
  CHECKOUT_OTP_RESEND_SECONDS,
  CHECKOUT_OTP_MAX_ATTEMPTS,
  type CheckoutOtpChannel,
} from './checkout-otp.security';

const keyFor = (
  checkoutId: string,
  channel: CheckoutOtpChannel,
) => `checkout:otp:v1:${checkoutId}:${channel}`;

const STORE_SCRIPT = `
if redis.call('HGET', KEYS[1], 'verified') == '1' then
  return 0
end

local attempts = tonumber(
  redis.call('HGET', KEYS[1], 'attempts') or '0'
)

if attempts >= tonumber(ARGV[5]) then
  return 0
end

local last = redis.call('HGET', KEYS[1], 'sentAt')
local now = tonumber(redis.call('TIME')[1])

if last and now - tonumber(last) < tonumber(ARGV[3]) then
  return 0
end

redis.call('HSET', KEYS[1],
  'hash', ARGV[1],
  'identifier', ARGV[2],
  'sentAt', now,
  'attempts', tonumber(redis.call('HGET', KEYS[1], 'attempts') or '0'),
  'used', 0,
  'delivered', 0,
  'verified', 0
)

redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
return 1
`;

const VERIFY_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  return 'EXPIRED'
end

if redis.call('HGET', KEYS[1], 'used') == '1' then
  return 'USED'
end

if redis.call('HGET', KEYS[1], 'delivered') ~= '1' then
  return 'NOT_DELIVERED'
end

local attempts = tonumber(
  redis.call('HGET', KEYS[1], 'attempts') or '0'
)

if attempts >= tonumber(ARGV[3]) then
  return 'LOCKED'
end

if redis.call('HGET', KEYS[1], 'identifier') ~= ARGV[1]
or redis.call('HGET', KEYS[1], 'hash') ~= ARGV[2] then
  redis.call('HINCRBY', KEYS[1], 'attempts', 1)
  return 'INVALID'
end

redis.call('HSET', KEYS[1], 'used', 1, 'verified', 1)
redis.call('HDEL', KEYS[1], 'hash')
return 'VERIFIED'
`;

export const checkoutOtpStore = {
  async markDelivered(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    hash: string,
  ): Promise<boolean> {
    const result = await nativeRedisClient.eval(
      `
      if redis.call('HGET', KEYS[1], 'hash') ~= ARGV[1] then
        return 0
      end
      redis.call('HSET', KEYS[1], 'delivered', 1)
      return 1
      `,
      1,
      keyFor(checkoutId, channel),
      hash,
    );
    return Number(result) === 1;
  },

  async invalidate(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    hash: string,
  ): Promise<void> {
    await nativeRedisClient.eval(
      `
      if redis.call('HGET', KEYS[1], 'hash') == ARGV[1] then
        redis.call('HDEL', KEYS[1], 'hash')
        redis.call('HSET', KEYS[1], 'used', 1)
      end
      return 1
      `,
      1,
      keyFor(checkoutId, channel),
      hash,
    );
  },

  async save(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    identifier: string,
    hash: string,
  ): Promise<boolean> {
    const result = await nativeRedisClient.eval(
      STORE_SCRIPT,
      1,
      keyFor(checkoutId, channel),
      hash,
      identifier,
      CHECKOUT_OTP_RESEND_SECONDS,
      CHECKOUT_OTP_EXPIRY_SECONDS,
      CHECKOUT_OTP_MAX_ATTEMPTS,
    );

    return Number(result) === 1;
  },

  async verify(
    checkoutId: string,
    channel: CheckoutOtpChannel,
    identifier: string,
    hash: string,
  ): Promise<string> {
    const result = await nativeRedisClient.eval(
      VERIFY_SCRIPT,
      1,
      keyFor(checkoutId, channel),
      identifier,
      hash,
      CHECKOUT_OTP_MAX_ATTEMPTS,
    );

    return String(result);
  },
};
