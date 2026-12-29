-- Grant the narrowly scoped manual payment verification action to the seeded
-- system Admin role while preserving all existing customized permission keys.
UPDATE "admin_roles"
SET "permissions" = array_append("permissions", 'payments:verify_sync'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'admin'
  AND "isSystem" = TRUE
  AND NOT ('payments:verify_sync' = ANY("permissions"));
