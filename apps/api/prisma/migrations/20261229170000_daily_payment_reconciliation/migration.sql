CREATE TABLE "daily_payment_reconciliations" (
  "id" TEXT NOT NULL,
  "businessDate" DATE NOT NULL,
  "status" TEXT NOT NULL,
  "orderCount" INTEGER NOT NULL DEFAULT 0,
  "ledgerCount" INTEGER NOT NULL DEFAULT 0,
  "mismatchCount" INTEGER NOT NULL DEFAULT 0,
  "currencyTotals" JSONB NOT NULL,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "daily_payment_reconciliations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_payment_reconciliations_businessDate_key"
  ON "daily_payment_reconciliations"("businessDate");
