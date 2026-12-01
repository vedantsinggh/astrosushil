#!/usr/bin/env bash
# =============================================================================
# Astro Sushil PRODUCTION - Guarded, Resumable MongoDB -> PostgreSQL Migration.
#
# Uses the existing repository scripts (never mutates MongoDB or S3 objects):
#   1. Inspects all running containers via scripts/lib/vps_inspect.py and
#      enforces a maintenance freeze on every active MongoDB/BullMQ writer
#      before taking the final export (recording stopped names for rollback).
#   2. apps/api/src/scripts/dump-mongo-readonly.ts   (JSON + Extended JSON backup)
#   3. apps/api/src/scripts/migrate-from-mongo.ts    (dry-run + idempotent upsert)
#   4. apps/api/src/scripts/reconcile-migration.ts   (record + money + GST parity)
#   5. infrastructure/testing/sql/verify-database.sql (read-only FK/constraint audit)
#   6. apps/api/src/scripts/backfill-report-storage-keys.ts
#
# Usage:
#   ./scripts/migrate-production-from-mongo.sh [options]
#
# Options:
#   --dry-run             Export/reuse dump and run migrate-from-mongo --dry-run only
#   --backup-only         Take PostgreSQL + MongoDB read-only backups and exit
#   --skip-dump           Reuse --backup-dir instead of connecting to MongoDB Atlas
#   --backup-dir DIR      Existing Mongo JSON backup dir under $PROD_MONGO_BACKUP_DIR
#   --db NAME             Override MongoDB database name passed to dump-mongo-readonly.ts
#   --resume              Resume an incomplete migration (MIGRATION_STATUS != COMPLETED)
#   --recovery-mode       Explicit override to re-run after MIGRATION_STATUS=COMPLETED
#   -h, --help            Show this help
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/production-common.sh
source "$SCRIPT_DIR/lib/production-common.sh"

DRY_RUN=0
BACKUP_ONLY=0
SKIP_DUMP=0
BACKUP_DIR=""
MONGO_DB_NAME=""
RESUME_MODE=0
RECOVERY_MODE=0

while (($#)); do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --backup-only) BACKUP_ONLY=1; shift ;;
    --skip-dump) SKIP_DUMP=1; shift ;;
    --backup-dir) BACKUP_DIR="${2:?--backup-dir needs a directory}"; shift 2 ;;
    --db) MONGO_DB_NAME="${2:?--db needs a database name}"; shift 2 ;;
    --resume) RESUME_MODE=1; shift ;;
    --recovery-mode) RECOVERY_MODE=1; shift ;;
    -h|--help) print_script_help "$0"; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

assert_safe_prod_root
require_docker
validate_production_env

install -d -m 700 "$PROD_DATA_DIR" "$PROD_PG_BACKUP_DIR" "$PROD_MONGO_BACKUP_DIR" "$PROD_LOG_DIR" "$PROD_ROLLBACK_DIR"

MIGRATION_STATE_ACTIVE=0
MIGRATION_STARTED_TS=""
MIGRATION_BACKUP_PATH=""

_on_migration_exit() {
  local rc=$?
  if (( rc != 0 && MIGRATION_STATE_ACTIVE == 1 )); then
    local fail_ts
    fail_ts="$(date -u +%Y%m%dT%H%M%SZ)"
    umask 077
    cat >"$MIGRATION_STATE_FILE" <<EOF
MIGRATION_STATUS=FAILED
STARTED_AT=${MIGRATION_STARTED_TS:-unknown}
FAILED_AT=$fail_ts
EXIT_CODE=$rc
MONGO_BACKUP_DIR=${MIGRATION_BACKUP_PATH:-unknown}
EOF
    chmod 600 "$MIGRATION_STATE_FILE" || true
    log_error "Migration failed (exit=$rc); marked $MIGRATION_STATE_FILE as MIGRATION_STATUS=FAILED (never COMPLETED)."
  fi
}
trap _on_migration_exit EXIT

verify_no_active_mongo_writers() {
  local context="$1" remaining
  remaining="$(python3 "$SCRIPT_DIR/lib/vps_inspect.py" --mongo-writers)" \
    || die "Writer verification failed during: $context"
  if [[ -n "$remaining" ]]; then
    log_error "One or more MongoDB-writer containers are running ($context):"
    printf '%s\n' "$remaining" >&2
    die "Refusing to proceed while active MongoDB writers remain running."
  fi
}

# 1. Check migration-state marker
if [[ -f "$MIGRATION_STATE_FILE" ]]; then
  CUR_STATUS="$(env_file_get "$MIGRATION_STATE_FILE" MIGRATION_STATUS || true)"
  if [[ "$CUR_STATUS" == "COMPLETED" ]]; then
    if (( RECOVERY_MODE == 0 && DRY_RUN == 0 && BACKUP_ONLY == 0 )); then
      die "MongoDB migration already completed ($(env_file_get "$MIGRATION_STATE_FILE" COMPLETED_AT || echo unknown)). Refusing duplicate import. Pass --recovery-mode only for explicit recovery."
    fi
    if (( RECOVERY_MODE == 1 && DRY_RUN == 0 )); then
      log_warn "Migration marker is already COMPLETED. Running in explicit --recovery-mode."
      confirm_phrase "RECOVER MIGRATED PRODUCTION DB"
    fi
  elif [[ ( "$CUR_STATUS" == "IN_PROGRESS" || "$CUR_STATUS" == "FAILED" ) && "$RESUME_MODE" == "0" && "$DRY_RUN" == "0" && "$BACKUP_ONLY" == "0" ]]; then
    log_warn "Previous migration state is $CUR_STATUS. Re-run with --resume to continue safely."
    confirm_yes "Continue resuming incomplete migration?" || exit 1
  fi
fi

# 2. Verify AWS S3 bucket env vars so digital downloads & reports resolve asset keys
API_ENV="$PROD_ENV_DIR/api.env"
AWS_BUCKET="$(env_file_get "$API_ENV" AWS_STORAGE_BUCKET_NAME || true)"
AWS_REGION="$(env_file_get "$API_ENV" AWS_S3_REGION_NAME || true)"
LEGACY_BUCKETS="$(env_file_get "$API_ENV" STORAGE_LEGACY_AWS_BUCKETS || true)"
[[ -n "$AWS_BUCKET" && -n "$AWS_REGION" ]] || die "AWS_STORAGE_BUCKET_NAME and AWS_S3_REGION_NAME must be set in $API_ENV before migration so digital download assetKeys resolve."
log_info "Active AWS S3 target for migration resolution: bucket=$AWS_BUCKET region=$AWS_REGION legacy=${LEGACY_BUCKETS:-(none)}"

# 3. Inspect and freeze active legacy MongoDB/BullMQ writers before final export
log_step "Inspecting active containers capable of MongoDB/BullMQ writes"
ACTIVE_WRITERS="$(python3 "$SCRIPT_DIR/lib/vps_inspect.py" --mongo-writers)" \
  || die "Failed to inspect Docker containers for active MongoDB writers. Refusing to continue without verified freeze status."

if (( DRY_RUN == 1 || BACKUP_ONLY == 1 || SKIP_DUMP == 1 )); then
  if [[ -n "$ACTIVE_WRITERS" ]]; then
    log_warn "Active potential MongoDB/BullMQ writers detected (NOT stopped because current mode does not take a cutover freeze dump):"
    printf '%s\n' "$ACTIVE_WRITERS" >&2
  else
    log_ok "No active legacy MongoDB-writer containers running."
  fi
else
  if [[ -n "$ACTIVE_WRITERS" ]]; then
    log_warn "Active containers capable of writing to MongoDB or consuming BullMQ jobs detected:"
    printf '%s\n' "$ACTIVE_WRITERS" >&2
    log_warn "All HTTP and background-worker writers (including node src/server.js and older/branch containers) MUST be stopped before taking the final export."
    if confirm_phrase "FREEZE LEGACY MONGO WRITERS"; then
      touch "$FROZEN_LEGACY_LIST" "$PROD_ROLLBACK_DIR/frozen-legacy-containers.log"
      chmod 600 "$FROZEN_LEGACY_LIST" "$PROD_ROLLBACK_DIR/frozen-legacy-containers.log"
      FREEZE_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
      FREEZE_FAILS=0
      FROZEN_TARGETS=()
      while IFS=$'\t' read -r cname rest; do
        [[ -n "$cname" ]] || continue
        # Record container BEFORE stopping so partial failures or interruption cannot lose rollback info.
        if ! grep -Fxq "$cname" "$FROZEN_LEGACY_LIST"; then
          printf '%s\n' "$cname" >>"$FROZEN_LEGACY_LIST"
        fi
        printf '%s\tATTEMPT_STOP\t%s\t%s\n' "$FREEZE_TS" "$cname" "$rest" >>"$PROD_ROLLBACK_DIR/frozen-legacy-containers.log"
        FROZEN_TARGETS+=("$cname")

        log_info "Stopping legacy MongoDB-capable container (preserved for rollback): $cname"
        if docker stop "$cname" >/dev/null; then
          printf '%s\tSTOPPED\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$cname" >>"$PROD_ROLLBACK_DIR/frozen-legacy-containers.log"
        else
          log_error "Failed to stop legacy MongoDB writer container: $cname"
          printf '%s\tSTOP_FAILED\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$cname" >>"$PROD_ROLLBACK_DIR/frozen-legacy-containers.log"
          FREEZE_FAILS=$((FREEZE_FAILS + 1))
        fi
      done <<<"$ACTIVE_WRITERS"

      (( FREEZE_FAILS == 0 )) || die "$FREEZE_FAILS legacy writer container(s) failed to stop cleanly. Stopped names remain recorded in $FROZEN_LEGACY_LIST for rollback."

      for cname in "${FROZEN_TARGETS[@]}"; do
        cstate="$(docker inspect --format '{{.State.Running}}:{{.State.Status}}' "$cname" 2>/dev/null || echo 'true:unknown')"
        [[ "$cstate" == false:* && "$cstate" != *:restarting ]] \
          || die "Container '$cname' is still active ($cstate) after docker stop; refusing final MongoDB dump."
      done

      verify_no_active_mongo_writers "post-freeze check"
      log_ok "All active MongoDB-writer containers stopped, verified, and recorded in $FROZEN_LEGACY_LIST"
    else
      die "Cannot run final MongoDB export while active writers remain running."
    fi
  else
    log_ok "Verified zero running legacy MongoDB-writer containers."
  fi
fi

# 4. Ensure prod-postgres is running & healthy, and prod-api image exists
log_step "Ensuring prod-postgres is running and healthy"
prod_compose up -d prod-postgres
wait_prod_service_healthy prod-postgres 120

if [[ -z "$(docker images -q "astro-prod-api:$(env_file_get "$PROD_ENV_DIR/build.env" PROD_IMAGE_TAG || echo latest)")" ]]; then
  log_step "Building astro-prod-api image for migration tooling"
  prod_compose build prod-api
fi

# 5. Pre-migration PostgreSQL backup (never prunes existing backups)
if (( DRY_RUN == 0 )); then
  log_step "Taking pre-migration PostgreSQL backup"
  "$SCRIPT_DIR/backup-postgres.sh" --label pre-migration --keep 0
fi

# 6. Apply Prisma migrations
log_step "Applying Prisma schema migrations to prod-postgres"
prod_compose --profile tools run --rm prod-migrate npx prisma migrate deploy --schema prisma/schema.prisma

# 7. Export MongoDB read-only (JSON + Extended JSON) outside the repository
TS="$(date -u +%Y%m%dT%H%M%SZ)"
if (( SKIP_DUMP == 1 )); then
  [[ -n "$BACKUP_DIR" && -d "$BACKUP_DIR" ]] || die "--skip-dump requires an existing --backup-dir"
  [[ "$BACKUP_DIR" == "$PROD_MONGO_BACKUP_DIR"* ]] || die "--backup-dir must live inside $PROD_MONGO_BACKUP_DIR"
  HOST_JSON_DIR="$BACKUP_DIR"
else
  if (( DRY_RUN == 0 && BACKUP_ONLY == 0 )); then
    verify_no_active_mongo_writers "pre-final-dump check"
  fi
  EXPORT_BASE="$PROD_MONGO_BACKUP_DIR/$TS"
  HOST_JSON_DIR="$EXPORT_BASE/json"
  HOST_EJSON_DIR="$EXPORT_BASE/ejson"
  install -d -m 700 "$EXPORT_BASE" "$HOST_JSON_DIR" "$HOST_EJSON_DIR"

  MONGO_URI="${MONGODB_URL:-}"
  if [[ -z "$MONGO_URI" ]]; then
    if ! { : </dev/tty; } 2>/dev/null; then
      die "MONGODB_URL is not set and no interactive terminal is available."
    fi
    printf 'Enter read-only MongoDB Atlas URI (input hidden, never logged or saved): ' >/dev/tty
    IFS= read -rs MONGO_URI </dev/tty
    printf '\n' >/dev/tty
  fi
  [[ -n "$MONGO_URI" ]] || die "MONGODB_URL cannot be empty"

  REL_JSON="/backups/mongo/$TS/json"
  REL_EJSON="/backups/mongo/$TS/ejson"
  DUMP_ARGS=("--out=$REL_JSON" "--backup=$REL_EJSON")
  [[ -n "$MONGO_DB_NAME" ]] && DUMP_ARGS+=("--db=$MONGO_DB_NAME")

  log_step "Running read-only MongoDB dump (JSON + Extended JSON) -> $EXPORT_BASE"
  prod_compose --profile tools run --rm -e MONGODB_URL="$MONGO_URI" prod-migrate \
    npx tsx src/scripts/dump-mongo-readonly.ts "${DUMP_ARGS[@]}"
  unset MONGO_URI

  chmod 700 "$EXPORT_BASE" "$HOST_JSON_DIR" "$HOST_EJSON_DIR"
  find "$EXPORT_BASE" -type f -exec chmod 600 {} +
  [[ -f "$HOST_JSON_DIR/_manifest.json" ]] || die "Mongo dump failed: missing $HOST_JSON_DIR/_manifest.json"
  log_ok "Read-only MongoDB dump saved with restrictive permissions at $EXPORT_BASE"
fi

if (( BACKUP_ONLY == 1 )); then
  log_ok "--backup-only complete. No data was imported into PostgreSQL."
  exit 0
fi

REL_PATH="${HOST_JSON_DIR#"$PROD_MONGO_BACKUP_DIR"/}"
CONTAINER_JSON_DIR="/backups/mongo/$REL_PATH"

# 8. Run dry-run migration first & show anomalies
log_step "Running MongoDB -> PostgreSQL migration DRY RUN"
prod_compose --profile tools run --rm prod-migrate \
  npx tsx src/scripts/migrate-from-mongo.ts --dry-run --backup-dir="$CONTAINER_JSON_DIR"

if (( DRY_RUN == 1 )); then
  log_ok "Dry run complete. No data written to PostgreSQL."
  exit 0
fi

# 9. Confirm before writing to PostgreSQL
log_warn "Next step imports data from $HOST_JSON_DIR into production PostgreSQL (idempotent upserts; MongoDB & S3 are NOT modified)."
confirm_phrase "MIGRATE PRODUCTION FROM MONGO"

MIGRATION_STARTED_TS="$TS"
MIGRATION_BACKUP_PATH="$HOST_JSON_DIR"
MIGRATION_STATE_ACTIVE=1
umask 077
cat >"$MIGRATION_STATE_FILE" <<EOF
MIGRATION_STATUS=IN_PROGRESS
STARTED_AT=$TS
MONGO_BACKUP_DIR=$HOST_JSON_DIR
EOF
chmod 600 "$MIGRATION_STATE_FILE"

# 10. Apply migration
log_step "Applying MongoDB -> PostgreSQL migration"
prod_compose --profile tools run --rm prod-migrate \
  npx tsx src/scripts/migrate-from-mongo.ts --apply --force --backup-dir="$CONTAINER_JSON_DIR"

ANOMALY_FILE="$HOST_JSON_DIR/migration-anomalies.txt"
ANOMALY_COUNT=0
if [[ -f "$ANOMALY_FILE" ]]; then
  chmod 600 "$ANOMALY_FILE"
  ANOMALY_COUNT="$(grep -c '.' "$ANOMALY_FILE" || true)"
  log_warn "Source-data anomalies recorded ($ANOMALY_COUNT lines) at $ANOMALY_FILE"
  head -n 30 "$ANOMALY_FILE" || true
fi

# 11. Reconciliation gate
log_step "Running migration reconciliation (record counts, money totals, GST, invoice numbers)"
if ! prod_compose --profile tools run --rm prod-migrate \
  npx tsx src/scripts/reconcile-migration.ts --backup-dir="$CONTAINER_JSON_DIR"; then
  log_error "Reconciliation FAILED! Refusing cutover. Inspect anomalies and PostgreSQL state before proceeding."
  exit 1
fi
log_ok "Reconciliation passed"

# 12. Backfill legacy report storageKey values (verify S3 objects exist, never modify S3)
log_step "Backfilling legacy report storage keys (dry-run then execute)"
prod_compose --profile tools run --rm prod-migrate \
  npx tsx src/scripts/backfill-report-storage-keys.ts
prod_compose --profile tools run --rm prod-migrate \
  npx tsx src/scripts/backfill-report-storage-keys.ts --execute

# 13. Read-only SQL verification
log_step "Running read-only SQL integrity verification (verify-database.sql)"
PG_ENV="$PROD_ENV_DIR/postgres.env"
PG_USER="$(env_file_get "$PG_ENV" POSTGRES_USER)"
PG_DB="$(env_file_get "$PG_ENV" POSTGRES_DB)"
SQL_FILE="$REPO_ROOT/infrastructure/testing/sql/verify-database.sql"
EXPECTED_MIGRATIONS="$(find "$REPO_ROOT/apps/api/prisma/migrations" -mindepth 2 -maxdepth 2 -name migration.sql | wc -l | tr -d ' ')"
EXPECTED_FKS="$(grep -c '@relation([^)]*fields:' "$REPO_ROOT/apps/api/prisma/schema.prisma" || true)"

VERIFY_OUT="$(prod_compose exec -T prod-postgres psql -X -q -v ON_ERROR_STOP=1 -At -F $'\t' \
  -v expected_migrations="$EXPECTED_MIGRATIONS" -v expected_fks="$EXPECTED_FKS" \
  -U "$PG_USER" -d "$PG_DB" <"$SQL_FILE")"
printf '%s\n' "$VERIFY_OUT"
if printf '%s\n' "$VERIFY_OUT" | awk -F'\t' '$3 == "FAIL" { found=1 } END { exit !found }'; then
  log_error "SQL integrity verification reported FAIL rows! Refusing cutover."
  exit 1
fi
log_ok "SQL integrity verification passed with 0 FAIL rows"

# 14. Pre-worker safety inspection (pending outbox & queued reports)
log_step "Checking pending outbound_messages and non-completed reports before starting worker"
prod_compose exec -T prod-postgres psql -U "$PG_USER" -d "$PG_DB" -c "
  SELECT 'outbound_messages' AS table_name, status::text, count(*) FROM outbound_messages GROUP BY 2
  UNION ALL
  SELECT 'reports' AS table_name, status::text, count(*) FROM reports GROUP BY 2
  ORDER BY 1, 2;
"

# 15. Persist completion state marker (unreachable on any failure above)
MIGRATION_STATE_ACTIVE=0
DONE_TS="$(date -u +%Y%m%dT%H%M%SZ)"
cat >"$MIGRATION_STATE_FILE" <<EOF
MIGRATION_STATUS=COMPLETED
STARTED_AT=$TS
COMPLETED_AT=$DONE_TS
MONGO_BACKUP_DIR=$HOST_JSON_DIR
ANOMALY_COUNT=$ANOMALY_COUNT
RECONCILED=true
EOF
chmod 600 "$MIGRATION_STATE_FILE"

log_ok "One-time MongoDB -> PostgreSQL migration completed and marked COMPLETED ($MIGRATION_STATE_FILE)."
log_info "Reminder: Super Admin must initialize INV-AS invoice counter via Admin UI or POST /api/v1/admin/invoices/counter/initialize after API startup."
