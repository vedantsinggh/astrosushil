ALTER TABLE "merchant_shipping_destinations"
  ADD COLUMN "reconciliationRequestedAt" TIMESTAMP(3),
  ADD COLUMN "lastReconciledAt" TIMESTAMP(3),
  ADD COLUMN "reconciliationError" TEXT,
  ADD COLUMN "removalRequestedAt" TIMESTAMP(3),
  ADD COLUMN "removalCompletedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedByAdminId" TEXT,
  ADD COLUMN "verificationNote" TEXT;

ALTER TABLE "merchant_product_status"
  ADD COLUMN "destinationStatuses" JSONB;
