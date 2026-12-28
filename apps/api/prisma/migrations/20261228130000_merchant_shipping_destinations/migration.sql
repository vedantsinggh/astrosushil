CREATE TABLE "merchant_shipping_destinations" (
  "countryCode" VARCHAR(2) NOT NULL,
  "shippingService" TEXT,
  "shippingPriceMicros" BIGINT,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "merchant_shipping_destinations_pkey" PRIMARY KEY ("countryCode"),
  CONSTRAINT "merchant_shipping_destinations_country_format" CHECK ("countryCode" ~ '^[A-Z]{2}$'),
  CONSTRAINT "merchant_shipping_destinations_not_india" CHECK ("countryCode" <> 'IN'),
  CONSTRAINT "merchant_shipping_destinations_verified_config" CHECK (
    "verifiedAt" IS NULL OR (
      "shippingService" IS NOT NULL AND length(trim("shippingService")) > 0 AND
      "shippingPriceMicros" IS NOT NULL AND "shippingPriceMicros" >= 0
    )
  ),
  CONSTRAINT "merchant_shipping_destinations_enabled_verified" CHECK (
    NOT "enabled" OR "verifiedAt" IS NOT NULL
  )
);

CREATE INDEX "merchant_shipping_destinations_enabled_verifiedAt_idx"
  ON "merchant_shipping_destinations"("enabled", "verifiedAt");
