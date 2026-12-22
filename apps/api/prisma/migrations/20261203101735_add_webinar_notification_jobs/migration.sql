-- CreateEnum
CREATE TYPE "WebinarNotificationJobType" AS ENUM ('ANNOUNCEMENT', 'PURCHASE_CONFIRMATION', 'REMINDER_24H', 'REMINDER_15M', 'RESCHEDULED', 'CANCELLED', 'RECORDING_AVAILABLE');

-- CreateEnum
CREATE TYPE "WebinarNotificationJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'CANCELLED', 'FAILED');

-- CreateTable
CREATE TABLE "webinar_notification_jobs" (
    "id" TEXT NOT NULL,
    "webinarId" TEXT NOT NULL,
    "userId" TEXT,
    "jobType" "WebinarNotificationJobType" NOT NULL,
    "status" "WebinarNotificationJobStatus" NOT NULL DEFAULT 'PENDING',
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "processedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinar_notification_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "webinar_notification_jobs_idempotencyKey_key" ON "webinar_notification_jobs"("idempotencyKey");

-- CreateIndex
CREATE INDEX "webinar_notification_jobs_status_scheduledFor_idx" ON "webinar_notification_jobs"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "webinar_notification_jobs_webinarId_jobType_status_idx" ON "webinar_notification_jobs"("webinarId", "jobType", "status");

-- AddForeignKey
ALTER TABLE "webinar_notification_jobs" ADD CONSTRAINT "webinar_notification_jobs_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "webinars"("id") ON DELETE CASCADE ON UPDATE CASCADE;
