ALTER TABLE "products"
ADD COLUMN "displayOrder" INTEGER;

CREATE INDEX "products_categoryId_displayOrder_idx"
ON "products" ("categoryId", "displayOrder");


-- Preserve the existing catalogue order.
WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY "categoryId"
               ORDER BY "requiresShipping" DESC,
                        "createdAt" DESC,
                        id ASC
           ) AS position
    FROM "products"
    WHERE "categoryId" IS NOT NULL
)
UPDATE "products" AS p
SET "displayOrder" = ranked.position::INTEGER
FROM ranked
WHERE p.id = ranked.id;
