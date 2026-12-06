import { beforeEach, describe, expect, it, vi } from 'vitest';

// Staff sessions slide (owner decision 2026-12-04): each refresh issues a token that lasts the staff
// idle timeout (default 24h) from now, so an active session keeps going and an idle one ends.
const NOW = new Date('2026-12-04T10:00:00.000Z').getTime();
const HOUR = 3600_000;

const state = vi.hoisted(() => ({
  role: 'ADMIN' as string,
  created: [] as Array<{ expiresAt: Date }>,
}));

const tx = vi.hoisted(() => ({
  refreshToken: {
    findUnique: vi.fn(),
    updateMany: vi.fn(async () => ({ count: 1 })),
    create: vi.fn(async ({ data }: { data: { expiresAt: Date } }) => {
      state.created.push(data);
      return data;
    }),
  },
  user: { findUnique: vi.fn(async () => ({ role: state.role })) },
}));

vi.mock('../../src/services/prisma.service', () => ({
  prisma: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) },
}));

import { TokenService, isStaffRole } from '../../src/services/token.service';

describe('staff session idle timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    state.created = [];
    // The token being rotated was issued 23h ago and expires in 1h.
    tx.refreshToken.findUnique.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      revokedAt: null,
      expiresAt: new Date(NOW + HOUR),
    });
  });

  it('extends a staff session to 24h from the refresh, not from login', async () => {
    state.role = 'ADMIN';
    const result = await TokenService.rotateRefreshToken('raw', '60d');
    expect(result.expiresAt.getTime()).toBe(NOW + 24 * HOUR);
    expect(state.created[0].expiresAt.getTime()).toBe(NOW + 24 * HOUR);
  });

  it('gives customers the normal refresh lifetime', async () => {
    state.role = 'USER';
    const result = await TokenService.rotateRefreshToken('raw', '60d');
    expect(result.expiresAt.getTime()).toBe(NOW + 60 * 24 * HOUR);
  });

  it('refuses a staff token that has been idle past its expiry', async () => {
    state.role = 'SUPPORT';
    tx.refreshToken.findUnique.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      revokedAt: null,
      expiresAt: new Date(NOW - 1),
    });
    await expect(TokenService.rotateRefreshToken('raw', '60d')).rejects.toThrow('Invalid, expired, or revoked refresh token');
  });

  it('knows the staff roles', () => {
    expect(['SUPER_ADMIN', 'ADMIN', 'SUPPORT'].every(isStaffRole)).toBe(true);
    expect(isStaffRole('USER')).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
  });
});
