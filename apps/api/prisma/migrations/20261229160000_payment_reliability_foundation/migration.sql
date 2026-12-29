-- Add durable webhook retry state and worker heartbeat history without rewriting
-- existing webhook records or deleting any payment data.
ALTER TABLE "webhook_events"
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "leaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "lastError" TEXT;

ALTER TABLE "webhook_events"
  ALTER COLUMN "processedAt" DROP NOT NULL;

CREATE INDEX "webhook_events_status_nextAttemptAt_createdAt_idx"
  ON "webhook_events"("status", "nextAttemptAt", "createdAt");

CREATE TABLE "worker_heartbeats" (
  "id" TEXT NOT NULL,
  "workerName" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "stoppedAt" TIMESTAMP(3),
  "lastError" TEXT,
  CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "worker_heartbeats_instanceId_key"
  ON "worker_heartbeats"("instanceId");

CREATE INDEX "worker_heartbeats_workerName_lastSeenAt_idx"
  ON "worker_heartbeats"("workerName", "lastSeenAt");
