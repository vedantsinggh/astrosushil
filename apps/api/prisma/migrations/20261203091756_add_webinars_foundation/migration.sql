-- CreateEnum
CREATE TYPE "WebinarAccessType" AS ENUM ('FREE', 'PAID');

-- CreateEnum
CREATE TYPE "WebinarPublicationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "WebinarLifecycleStatus" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WebinarRecordingType" AS ENUM ('MP4', 'HLS', 'YOUTUBE', 'ZOOM_CLOUD', 'STORAGE_FILE');

-- CreateEnum
CREATE TYPE "WebinarRecordingVisibility" AS ENUM ('PUBLIC', 'ENTITLED_ONLY', 'PRIVATE');

-- CreateTable
CREATE TABLE "webinars" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "detailedDescription" TEXT NOT NULL,
    "bannerImageUrl" TEXT,
    "bannerImageKey" TEXT,
    "speakerName" TEXT NOT NULL,
    "speakerDescription" TEXT,
    "scheduledStartAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "zoomMeetingUrl" TEXT,
    "accessType" "WebinarAccessType" NOT NULL DEFAULT 'FREE',
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "salesDeadlineAt" TIMESTAMP(3),
    "publicationStatus" "WebinarPublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "lifecycleStatus" "WebinarLifecycleStatus" NOT NULL DEFAULT 'SCHEDULED',
    "publishedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webinar_series" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "bannerImageUrl" TEXT,
    "bannerImageKey" TEXT,
    "publicationStatus" "WebinarPublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinar_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webinar_series_sessions" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "webinarId" TEXT NOT NULL,
    "sessionOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinar_series_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webinar_entitlements" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "webinarId" TEXT NOT NULL,
    "source" "EntitlementSource" NOT NULL DEFAULT 'PURCHASE',
    "orderId" TEXT,
    "paymentTransactionId" TEXT,
    "status" "EntitlementStatus" NOT NULL DEFAULT 'ACTIVE',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinar_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webinar_recordings" (
    "id" TEXT NOT NULL,
    "webinarId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "recordingUrl" TEXT,
    "storageKey" TEXT,
    "recordingType" "WebinarRecordingType" NOT NULL DEFAULT 'STORAGE_FILE',
    "visibility" "WebinarRecordingVisibility" NOT NULL DEFAULT 'ENTITLED_ONLY',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webinar_recordings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "webinars_slug_key" ON "webinars"("slug");

-- CreateIndex
CREATE INDEX "webinars_publicationStatus_lifecycleStatus_scheduledStartAt_idx" ON "webinars"("publicationStatus", "lifecycleStatus", "scheduledStartAt");

-- CreateIndex
CREATE INDEX "webinars_accessType_publicationStatus_idx" ON "webinars"("accessType", "publicationStatus");

-- CreateIndex
CREATE INDEX "webinars_createdById_idx" ON "webinars"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "webinar_series_slug_key" ON "webinar_series"("slug");

-- CreateIndex
CREATE INDEX "webinar_series_publicationStatus_createdAt_idx" ON "webinar_series"("publicationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "webinar_series_sessions_webinarId_idx" ON "webinar_series_sessions"("webinarId");

-- CreateIndex
CREATE UNIQUE INDEX "webinar_series_sessions_seriesId_webinarId_key" ON "webinar_series_sessions"("seriesId", "webinarId");

-- CreateIndex
CREATE UNIQUE INDEX "webinar_series_sessions_seriesId_sessionOrder_key" ON "webinar_series_sessions"("seriesId", "sessionOrder");

-- CreateIndex
CREATE INDEX "webinar_entitlements_userId_webinarId_idx" ON "webinar_entitlements"("userId", "webinarId");

-- CreateIndex
CREATE INDEX "webinar_entitlements_userId_status_idx" ON "webinar_entitlements"("userId", "status");

-- CreateIndex
CREATE INDEX "webinar_entitlements_webinarId_idx" ON "webinar_entitlements"("webinarId");

-- CreateIndex
CREATE INDEX "webinar_entitlements_orderId_idx" ON "webinar_entitlements"("orderId");

-- CreateIndex
CREATE INDEX "webinar_entitlements_paymentTransactionId_idx" ON "webinar_entitlements"("paymentTransactionId");

-- CreateIndex
CREATE INDEX "webinar_recordings_webinarId_visibility_idx" ON "webinar_recordings"("webinarId", "visibility");

-- AddForeignKey
ALTER TABLE "webinars" ADD CONSTRAINT "webinars_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_series" ADD CONSTRAINT "webinar_series_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_series_sessions" ADD CONSTRAINT "webinar_series_sessions_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "webinar_series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_series_sessions" ADD CONSTRAINT "webinar_series_sessions_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "webinars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_entitlements" ADD CONSTRAINT "webinar_entitlements_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_entitlements" ADD CONSTRAINT "webinar_entitlements_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "webinars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_entitlements" ADD CONSTRAINT "webinar_entitlements_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_entitlements" ADD CONSTRAINT "webinar_entitlements_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "payment_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webinar_recordings" ADD CONSTRAINT "webinar_recordings_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "webinars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Partial unique index: prevent duplicate ACTIVE entitlements for the same user and webinar
CREATE UNIQUE INDEX "webinar_entitlements_active_user_webinar_key" ON "webinar_entitlements"("userId", "webinarId") WHERE "status" = 'ACTIVE';

-- Check constraints for domain integrity
ALTER TABLE "webinar_series_sessions" ADD CONSTRAINT "webinar_series_sessions_sessionOrder_check" CHECK ("sessionOrder" >= 1);
ALTER TABLE "webinars" ADD CONSTRAINT "webinars_durationMinutes_check" CHECK ("durationMinutes" > 0);
ALTER TABLE "webinars" ADD CONSTRAINT "webinars_pricePaise_check" CHECK ("pricePaise" >= 0);
