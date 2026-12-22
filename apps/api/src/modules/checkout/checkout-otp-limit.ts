import { createHmac } from 'node:crypto';
import { config } from '../../config';
import { nativeRedisClient } from '../../services/redis-client';
import { RateLimitError } from '../../errors/app-error';

const LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])

if count == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end

return count
`;

function keyFor(scope: string, value: string): string {
  const hash = createHmac('sha256', config.JWT_SECRET)
    .update(JSON.stringify(['checkout-verify', scope, value]))
    .digest('hex');

  return 'checkout:verify-limit:v1:' + scope + ':' + hash;
}

export async function assertCheckoutVerifyAllowed(
  identifier: string,
  ip: string,
): Promise<void> {
  const ipCount = Number(await nativeRedisClient.eval(
    LIMIT_SCRIPT,
    1,
    keyFor('ip', ip),
    900,
  ));

  if (ipCount > 50) {
    throw new RateLimitError(
      'Too many verification attempts. Try again later.',
    );
  }

  const identifierCount = Number(await nativeRedisClient.eval(
    LIMIT_SCRIPT,
    1,
    keyFor('identifier', identifier),
    900,
  ));

  if (identifierCount > 10) {
    throw new RateLimitError(
      'Too many verification attempts. Try again later.',
    );
  }
}


export async function assertAutomaticCheckoutAttemptAllowed(
  checkoutId: string,
): Promise<void> {
  const count = Number(await nativeRedisClient.eval(
    LIMIT_SCRIPT,
    1,
    keyFor('intent', checkoutId),
    1800,
  ));

  if (count > 5) {
    throw new RateLimitError(
      'Too many verification attempts. Please restart checkout.',
    );
  }
}
