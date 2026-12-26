import { config } from '../../config';
import { logger } from '../../utils/logger';
import { merchantService } from './merchant.service';

export class MerchantSyncWorker {
  private timer: NodeJS.Timeout | null = null;
  private reconciliationTimer: NodeJS.Timeout | null = null;
  private busy = false;
  private stopped = true;
  private inFlight: Promise<void> | null = null;
  constructor(private readonly tasks: Pick<typeof merchantService, 'processNext' | 'reconcile'> = merchantService, private readonly options: any = config) {}

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.timer = setInterval(() => this.tick(), this.options.GOOGLE_MERCHANT_SYNC_INTERVAL_SECONDS * 1000);
    this.timer.unref();
    if (this.options.GOOGLE_MERCHANT_RECONCILIATION_ENABLED) {
      this.reconciliationTimer = setInterval(() => this.reconcile(), 24 * 3600_000);
      this.reconciliationTimer.unref();
    }
  }

  private tick() {
    if (this.stopped || this.busy || !this.options.GOOGLE_MERCHANT_ENABLED) return;
    this.busy = true;
    this.inFlight = this.tasks.processNext().then(() => undefined).catch((error) => {
      logger.warn({ error: error instanceof Error ? error.message : 'unknown' }, '[MerchantSync] Worker tick failed');
    }).finally(() => { this.busy = false; this.inFlight = null; });
  }

  private reconcile() {
    if (this.stopped || !this.options.GOOGLE_MERCHANT_ENABLED || this.options.GOOGLE_MERCHANT_DRY_RUN || this.busy) return;
    this.busy = true;
    this.inFlight = this.tasks.reconcile().then(() => undefined).catch((error) => {
      logger.warn({ error: error instanceof Error ? error.message : 'unknown' }, '[MerchantSync] Daily reconciliation failed');
    }).finally(() => { this.busy = false; this.inFlight = null; });
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.reconciliationTimer) clearInterval(this.reconciliationTimer);
    this.timer = null;
    this.reconciliationTimer = null;
    await this.inFlight;
  }
}

export const merchantSyncWorker = new MerchantSyncWorker();
