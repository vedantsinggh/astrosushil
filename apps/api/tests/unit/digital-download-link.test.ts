import { describe, expect, it } from 'vitest';
import {
  createDigitalDownloadLink,
  verifyDigitalDownloadToken,
} from '../../src/modules/products/digital-download-link';

describe('Permanent digital download link', () => {
  const orderId = 'test-order-1';
  const userId = 'test-user-1';

  const token = () =>
    new URL(createDigitalDownloadLink(orderId, userId))
      .searchParams.get('token')!;

  it('generates a stable link without time expiry', () => {
    const first = createDigitalDownloadLink(orderId, userId);
    const second = createDigitalDownloadLink(orderId, userId);

    expect(first).toBe(second);
    expect(new URL(first).searchParams.has('expires')).toBe(false);
  });

  it('accepts the correct signed token', () => {
    expect(verifyDigitalDownloadToken(orderId, userId, token())).toBe(true);
  });

  it('rejects another order', () => {
    expect(verifyDigitalDownloadToken('another-order', userId, token())).toBe(false);
  });

  it('rejects another customer', () => {
    expect(verifyDigitalDownloadToken(orderId, 'another-user', token())).toBe(false);
  });

  it('rejects a modified token', () => {
    const original = token();
    const modified = (original[0] === 'a' ? 'b' : 'a') + original.slice(1);

    expect(verifyDigitalDownloadToken(orderId, userId, modified)).toBe(false);
  });

  it('rejects malformed and empty tokens', () => {
    for (const value of ['', 'invalid', 'a'.repeat(63), 'z'.repeat(64)]) {
      expect(verifyDigitalDownloadToken(orderId, userId, value)).toBe(false);
    }
  });
});
