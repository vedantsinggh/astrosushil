CREATE TYPE "MerchantSyncStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUBMITTED', 'FAILED', 'SKIPPED');

CREATE TABLE "merchant_sync_jobs" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "status" "MerchantSyncStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "lastSubmittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "merchant_sync_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "merchant_sync_jobs_productId_key" ON "merchant_sync_jobs"("productId");
CREATE INDEX "merchant_sync_jobs_status_availableAt_idx" ON "merchant_sync_jobs"("status", "availableAt");

CREATE TABLE "merchant_sync_control" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "paused" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "merchant_sync_control_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "merchant_sync_control_singleton" CHECK ("id" = 1)
);
INSERT INTO "merchant_sync_control" ("id", "paused", "updatedAt") VALUES (1, true, CURRENT_TIMESTAMP);

CREATE TABLE "merchant_product_status" (
  "offerId" TEXT NOT NULL,
  "googleStatus" TEXT,
  "issues" JSONB,
  "expiresAt" TIMESTAMP(3),
  "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "merchant_product_status_pkey" PRIMARY KEY ("offerId")
);

-- Transactional capture across admin, checkout, payment webhook, order cancellation/restock and
-- any future product writer. Unique productId coalesces concurrent edits into one durable job.
CREATE OR REPLACE FUNCTION enqueue_merchant_product_sync() RETURNS trigger AS $$
DECLARE pid TEXT;
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    pid := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  ELSE
    pid := CASE WHEN TG_OP = 'DELETE' THEN OLD."productId" ELSE NEW."productId" END;
  END IF;
  INSERT INTO "merchant_sync_jobs" ("id", "productId", "status", "availableAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, pid, 'PENDING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  WHERE TG_OP = 'DELETE' OR EXISTS (SELECT 1 FROM "products" WHERE id = pid)
  ON CONFLICT ("productId") DO UPDATE SET
    "version" = "merchant_sync_jobs"."version" + 1,
    "status" = CASE WHEN "merchant_sync_jobs"."status" = 'PROCESSING' THEN 'PROCESSING'::"MerchantSyncStatus" ELSE 'PENDING'::"MerchantSyncStatus" END,
    "availableAt" = CURRENT_TIMESTAMP,
    "lastError" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER merchant_sync_products AFTER INSERT OR UPDATE OR DELETE ON "products"
  FOR EACH ROW EXECUTE FUNCTION enqueue_merchant_product_sync();
CREATE TRIGGER merchant_sync_product_variants AFTER INSERT OR UPDATE OR DELETE ON "product_variants"
  FOR EACH ROW EXECUTE FUNCTION enqueue_merchant_product_sync();
