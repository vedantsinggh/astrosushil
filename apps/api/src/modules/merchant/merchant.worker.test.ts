import { afterEach, describe, expect, it, vi } from 'vitest';
import { MerchantSyncWorker } from './merchant.worker';

afterEach(() => vi.useRealTimers());
const settings = (overrides: Record<string, unknown> = {}) => ({ GOOGLE_MERCHANT_ENABLED: true, GOOGLE_MERCHANT_DRY_RUN: false, GOOGLE_MERCHANT_RECONCILIATION_ENABLED: false, GOOGLE_MERCHANT_SYNC_INTERVAL_SECONDS: 30, ...overrides });

describe('Merchant worker lifecycle', () => {
  it('does not process jobs while synchronization is disabled', async () => {
    vi.useFakeTimers();
    const processNext = vi.fn(async () => true);
    const reconcile = vi.fn(async () => 1);
    const worker = new MerchantSyncWorker({ processNext, reconcile } as any, settings({ GOOGLE_MERCHANT_ENABLED: false }));
    worker.start(); await vi.advanceTimersByTimeAsync(60_000); await worker.stop();
    expect(processNext).not.toHaveBeenCalled();
  });
  it('prevents overlapping local claims and awaits in-flight work on graceful shutdown', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const work = new Promise<boolean>((resolve) => { finish = () => resolve(true); });
    const processNext = vi.fn(() => work);
    const worker = new MerchantSyncWorker({ processNext, reconcile: vi.fn(async () => 0) } as any, settings());
    worker.start(); await vi.advanceTimersByTimeAsync(90_000);
    expect(processNext).toHaveBeenCalledTimes(1);
    let stopped = false; const stopping = worker.stop().then(() => { stopped = true; });
    await Promise.resolve(); expect(stopped).toBe(false);
    finish(); await stopping; expect(stopped).toBe(true);
  });
  it('runs configured daily reconciliation and restarts its timers cleanly', async () => {
    vi.useFakeTimers();
    const processNext = vi.fn(async () => true); const reconcile = vi.fn(async () => 5);
    const worker = new MerchantSyncWorker({ processNext, reconcile } as any, settings({ GOOGLE_MERCHANT_RECONCILIATION_ENABLED: true, GOOGLE_MERCHANT_SYNC_INTERVAL_SECONDS: 100_000 }));
    worker.start(); await vi.advanceTimersByTimeAsync(24 * 3600_000); expect(reconcile).toHaveBeenCalledTimes(1);
    await worker.stop(); worker.start(); await vi.advanceTimersByTimeAsync(24 * 3600_000); await worker.stop();
    expect(reconcile).toHaveBeenCalledTimes(2);
  });
});
