-- India shipping rate per product (owner decision 2026-12-04). Replaces the product-id lists
-- that were hardcoded in shop-pricing.ts; the same products keep the same rates.
CREATE TYPE "IndiaShipping" AS ENUM ('STANDARD', 'FREE', 'REDUCED');

ALTER TABLE "products" ADD COLUMN "indiaShipping" "IndiaShipping" NOT NULL DEFAULT 'STANDARD';

UPDATE "products" SET "indiaShipping" = 'FREE' WHERE "id" IN (
  '871a4caa-5d35-4ff6-95ef-674d837ed01f',
  'f35fe224-2258-472f-b8a7-6eb36a82dfb0',
  'bb86188b-ee77-426b-bbec-86018f452b9c',
  'f173e05f-63b0-4ae0-9320-da45efdbd4ba'
);

UPDATE "products" SET "indiaShipping" = 'REDUCED' WHERE "id" IN (
  '41fa7b03-6fd2-4417-a98b-fbf4a4c78300',
  'f7ceddda-4a5d-4a48-a9e0-48fe1460026a',
  'd9e0d1e7-4c6f-4cf6-bddd-c07b58234f4d',
  '96f4a5c0-e767-4bd5-a633-dd3eb2c12d82',
  '4528d802-ca59-4165-8c10-ad8dc3a43354',
  '4965d5b4-ab6f-435f-9080-8a00f01174eb',
  '522f57f1-5c2e-43f7-8ae5-4f385c43dab3',
  'd5158a8c-864f-4a78-96a0-2f15bdcea732',
  'a3e5e486-9bd8-4fec-acd5-7c0e5f64a7a9',
  '0b82f1e3-e6b4-4664-a40c-e5a1771ab9ef',
  '2c08b18b-a77b-4fa7-89a6-39ba3f436e6e',
  '238f4da7-289b-455f-986c-802ef17efe7c',
  'e936fda2-cc45-474c-a659-f63da5885db1'
);
