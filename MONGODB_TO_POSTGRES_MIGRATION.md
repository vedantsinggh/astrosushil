# MongoDB to PostgreSQL One-Time Production Migration Guide

This guide documents the zero-data-loss, repeatable, resumable migration from the legacy MongoDB Atlas database (`cluster0.2xs6or9.mongodb.net`) to the production PostgreSQL database (`prod-postgres`).

All migration tooling is orchestrated by [scripts/migrate-production-from-mongo.sh](./scripts/migrate-production-from-mongo.sh), wrapping the existing repository scripts without modifying or deleting MongoDB data or overwriting S3 objects.

---

## 1. Critical Pre-Migration Rules

1. **Never mutate MongoDB:** `dump-mongo-readonly.ts` connects with `readPreference: 'secondaryPreferred'` and issues only `listCollections` and `find`.
2. **Never overwrite S3 objects or change ACLs automatically:** Existing S3 URLs stay intact and readable during rollback.
3. **AWS Bucket Env Vars Must Be Set First:** `AWS_STORAGE_BUCKET_NAME`, `AWS_S3_REGION_NAME`, and `STORAGE_LEGACY_AWS_BUCKETS` (e.g. `astrosushil:ap-south-1,astro-sushil:ap-southeast-2` if spans both) **must** be configured in `/opt/astro-sushil/production/env/api.env` before running migration so `DigitalProductEntitlement.assetKey` and `ProductVariant.downloadKey` resolve properly.
4. **Stop EVERY MongoDB-Capable Process Before Final Export:** Not just the primary HTTP backend!

---

## 2. Inspecting & Freezing Legacy Backend Containers (HTTP + BullMQ Workers)

Your VPS currently runs three legacy backend containers alongside Docker Caddy (`astrosushil-staging-caddy`) and the testing stack (`astro_testing`):
- `astrosushil-staging-backend`
- `astrosushil-staging-backend-before-update`
- `astrosushil-staging-backend-before-invoice-0a9d5e7`

**Why name-only inspection is unsafe:** Even if `astrosushil-staging-caddy` proxies HTTP traffic to only one of those containers (e.g. `astrosushil-staging-backend`), **any** of the older running containers (`*-before-update`, `*-before-invoice-0a9d5e7`) that still has `MONGODB_URL` / `REDIS_*` configured can still run BullMQ workers, scheduled cron jobs, or background queues against Redis and `cluster0.2xs6or9.mongodb.net`.

### How Our Scripts Classify All Three (Read-Only)
`scripts/lib/vps_inspect.py` (invoked by `production-preflight.sh`, `migrate-production-from-mongo.sh`, and `production-cleanup-audit.sh`) inspects:
1. **Mounted Caddyfile (`/opt/astrosushil/staging/Caddyfile`):** Extracts which container/port serves HTTP traffic for `astrosushil.com`, `admin.astrosushil.com`, and `api/backend.astrosushil.com`.
2. **`docker inspect` + `docker top`:** Checks each running container's live processes (`server.js`, `worker.js`, `bullmq`, `node`) and non-secret env keys (`MONGODB_URL`/`MONGO_URI` scheme + host, `REDIS_URL`/`REDIS_HOST`).
3. **Write-Freeze Enforcement:** During `migrate-production-from-mongo.sh` (non-dry-run), every running non-`astro_production`/non-`astro_testing` container with MongoDB capability is listed with its HTTP/worker role and **must be stopped** (`docker stop`, never deleted!) after typing `FREEZE LEGACY MONGO WRITERS`. Their exact names are saved to `/opt/astro-sushil/production/rollback/frozen-legacy-containers.list` so `--rollback` can restart them if needed.

---

## 3. Running the Guarded Migration Workflow

### Step A: Dry-Run Export & Validation (Safe Before Freeze)
```bash
sudo ./scripts/migrate-production-from-mongo.sh --dry-run
```
- Exports read-only JSON + Extended JSON (`--backup`) to `/opt/astro-sushil/production/backups/mongo/<UTC_TS>/` (`chmod 700`/`600`).
- Runs `migrate-from-mongo.ts --dry-run` and reports record counts, merged accounts, duplicate phones, digital download key resolution rate, and pre-flight anomalies without writing to PostgreSQL.

### Step B: Final Cutover Import (With Legacy Writer Freeze)
```bash
sudo ./scripts/deploy-production.sh --migrate-only
# OR directly:
sudo ./scripts/migrate-production-from-mongo.sh
```
1. Inspects & freezes every running container capable of MongoDB/BullMQ writes (`FREEZE LEGACY MONGO WRITERS`).
2. Takes a pre-migration PostgreSQL backup (`./scripts/backup-postgres.sh --label pre-migration`).
3. Applies Prisma migrations (`prisma migrate deploy`).
4. Exports final MongoDB Atlas snapshot (JSON + Extended JSON) outside the repo (`chmod 700`/`600`).
5. Runs `migrate-from-mongo.ts --dry-run` and prompts `MIGRATE PRODUCTION FROM MONGO`.
6. Applies idempotent upserts (`migrate-from-mongo.ts --apply --force`), preserving `_id` in `legacyId`, resolving S3 keys for `DigitalProductEntitlement.assetKey` and `ProductVariant.downloadKey`, importing working hours, and deactivating legacy app-only consultation tiers.
7. Runs `reconcile-migration.ts` (record counts, INR totals, GST totals, `INV-AS/<n>` invoice numbers, transaction totals). Refuses cutover on any mismatch.
8. Runs `backfill-report-storage-keys.ts` (`--dry-run` then `--execute`).
9. Runs read-only SQL verification (`verify-database.sql`). Refuses cutover on any `FAIL`.
10. Prints `outbound_messages` and `reports` status counts before `prod-worker` starts.
11. Writes `/opt/astro-sushil/production/data/migration-state.env` with `MIGRATION_STATUS=COMPLETED`.

---

## 4. Resuming & Re-Run Guardrails

- Once `MIGRATION_STATUS=COMPLETED` is recorded, normal deployments via `deploy-production.sh --deploy` automatically skip MongoDB import.
- If interrupted mid-run (`MIGRATION_STATUS=IN_PROGRESS`), resume safely with:
  ```bash
  sudo ./scripts/migrate-production-from-mongo.sh --resume --skip-dump \
    --backup-dir /opt/astro-sushil/production/backups/mongo/<UTC_TS>/json
  ```
- Re-running after completion requires explicit `--recovery-mode` and typing `RECOVER MIGRATED PRODUCTION DB`.

---

## 5. Mandatory Post-Migration Human / Super Admin Actions

1. **Initialize GST Invoice Counter (`INV-AS/<n>`):** Sign into `https://admin.astrosushil.com` as Super Admin → **Invoices** → **Counter** → confirm `analysis.highest` → **Initialise counter** (or `POST /api/v1/admin/invoices/counter/initialize`). Never edit `invoice_counters` via SQL.
2. **Verify Historical Report & Digital Downloads:** Test 15-minute presigned S3 downloads for a migrated report and a migrated digital product entitlement.
3. **Verify Working Hours & Consultation Types:** Confirm Admin → **Availability** and **Consultation Types**.
4. **Verify Outbox & Report Queues:** Confirm Step 10 showed no unexpected `PENDING` messages or `QUEUED` reports before/after `prod-worker` starts.
5. **Post-Stabilization S3 Hardening (Optional):** Keep legacy S3 ACLs unchanged during the rollback window; only run `storageService.makePrivate(key)` after cutover is permanently accepted.
