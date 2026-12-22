import { randomUUID } from 'node:crypto';
import { nativeRedisClient } from '../../services/redis-client';
import { ConflictError } from '../../errors/app-error';

const keyFor = (checkoutId: string) =>
  `checkout:completion:v1:${checkoutId}`;

export async function acquireCheckoutCompletion(
  checkoutId: string,
): Promise<string> {
  const token = randomUUID();

  const acquired = await nativeRedisClient.setNxPx(
    keyFor(checkoutId),
    token,
    120000,
  );

  if (!acquired) {
    throw new ConflictError(
      'Checkout verification is already processing. Please retry shortly.',
    );
  }

  return token;
}

export async function releaseCheckoutCompletion(
  checkoutId: string,
  token: string,
): Promise<void> {
  await nativeRedisClient.eval(
    `
    if redis.call('GET', KEYS[1]) == ARGV[1] then
      return redis.call('DEL', KEYS[1])
    end
    return 0
    `,
    1,
    keyFor(checkoutId),
    token,
  );
}
