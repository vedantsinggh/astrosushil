-- Persist a bounded three-check schedule for newly created Razorpay orders.
-- Existing orders intentionally remain unscheduled, protecting historical payments.
ALTER TABLE "orders"
  ADD COLUMN "automaticReconciliationAttemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "automaticReconciliationLastCheckedAt" TIMESTAMP(3),
  ADD COLUMN "automaticReconciliationNextCheckAt" TIMESTAMP(3),
  ADD COLUMN "automaticReconciliationComplete" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "orders_auto_reconcile_due_idx"
  ON "orders"("paymentStatus", "paymentMethod", "automaticReconciliationComplete", "automaticReconciliationNextCheckAt");

CREATE FUNCTION set_order_initial_reconciliation_check() RETURNS trigger AS $$
BEGIN
  IF NEW."paymentMethod" = 'RAZORPAY'::"SalePaymentMethod"
     AND NEW."automaticReconciliationNextCheckAt" IS NULL THEN
    NEW."automaticReconciliationNextCheckAt" := NEW."createdAt" + INTERVAL '10 minutes';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "orders_set_initial_reconciliation_check"
  BEFORE INSERT ON "orders"
  FOR EACH ROW
  EXECUTE FUNCTION set_order_initial_reconciliation_check();
