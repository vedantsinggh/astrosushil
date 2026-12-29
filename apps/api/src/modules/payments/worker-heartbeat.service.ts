import crypto from 'node:crypto';
import { prisma } from '../../services/prisma.service';
import { logger } from '../../utils/logger';

const HEARTBEAT_INTERVAL_MS = 30_000;

export class WorkerHeartbeatService {
  private readonly instanceId = crypto.randomUUID();
  private timer: NodeJS.Timeout | null = null;
  private started = false;

  public async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.beat('RUNNING');
    this.timer = setInterval(() => void this.beat('RUNNING'), HEARTBEAT_INTERVAL_MS);
    this.timer.unref?.();
  }

  public async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.started) await this.beat('STOPPED');
    this.started = false;
  }

  private async beat(status: 'RUNNING' | 'STOPPED'): Promise<void> {
    const now = new Date();
    try {
      await prisma.workerHeartbeat.upsert({
        where: { instanceId: this.instanceId },
        create: {
          workerName: 'api-background-worker',
          instanceId: this.instanceId,
          status,
          startedAt: now,
          lastSeenAt: now,
          stoppedAt: status === 'STOPPED' ? now : null,
        },
        update: {
          status,
          lastSeenAt: now,
          stoppedAt: status === 'STOPPED' ? now : null,
        },
      });
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, '[WorkerHeartbeat] Could not persist heartbeat');
    }
  }
}

export const workerHeartbeatService = new WorkerHeartbeatService();
