CREATE TABLE "guest_cart_transfers" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "transferKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_cart_transfers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "guest_cart_transfers_userId_transferKey_key"
ON "guest_cart_transfers"("userId", "transferKey");

CREATE INDEX "guest_cart_transfers_createdAt_idx"
ON "guest_cart_transfers"("createdAt");
