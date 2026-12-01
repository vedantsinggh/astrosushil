#!/usr/bin/env bash
# =============================================================================
# Astro Sushil PRODUCTION PostgreSQL backup & guarded restore.
#
# Creates a consistent custom-format pg_dump (.dump) + .sha256 + .meta in
# $PROD_ROOT/backups/postgres (mode 700 / files mode 600).
#
# Usage:
#   ./scripts/backup-postgres.sh [--label pre-migration] [--keep 14]
#   ./scripts/backup-postgres.sh --restore /path/to/backup.dump
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/production-common.sh
source "$SCRIPT_DIR/lib/production-common.sh"

LABEL="manual"
KEEP_COUNT=0
KEEP_EXPLICIT=0
RESTORE_FILE=""

while (($#)); do
  case "$1" in
    --label) LABEL="${2:?--label needs a value}"; shift 2 ;;
    --keep)
      KEEP_COUNT="${2:?--keep needs a number}"
      [[ "$KEEP_COUNT" =~ ^[0-9]+$ ]] || die "--keep must be a non-negative integer (got '$KEEP_COUNT')"
      KEEP_EXPLICIT=1
      shift 2
      ;;
    --restore) RESTORE_FILE="${2:?--restore needs a file path}"; shift 2 ;;
    -h|--help) print_script_help "$0"; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

assert_safe_prod_root
require_docker

PG_ENV="$PROD_ENV_DIR/postgres.env"
[[ -f "$PG_ENV" ]] || die "Missing $PG_ENV"
PG_USER="$(env_file_get "$PG_ENV" POSTGRES_USER)"
PG_DB="$(env_file_get "$PG_ENV" POSTGRES_DB)"
[[ -n "$PG_USER" && -n "$PG_DB" ]] || die "POSTGRES_USER / POSTGRES_DB missing in $PG_ENV"

if [[ -n "$RESTORE_FILE" ]]; then
  [[ -f "$RESTORE_FILE" ]] || die "Restore file not found: $RESTORE_FILE"
  if [[ -f "${RESTORE_FILE}.sha256" ]]; then
    (cd "$(dirname "$RESTORE_FILE")" && sha256sum -c "$(basename "${RESTORE_FILE}.sha256")")
  else
    log_warn "No .sha256 sidecar found for $RESTORE_FILE"
  fi
  confirm_phrase "RESTORE $PROD_PROJECT $PG_DB"
  log_step "Stopping prod-api and prod-worker before database restore"
  prod_compose stop prod-api prod-worker >/dev/null 2>&1 || true
  prod_compose up -d prod-postgres
  wait_prod_service_healthy prod-postgres 90

  log_step "Restoring $PG_DB from $RESTORE_FILE (single transaction)"
  prod_compose exec -T prod-postgres psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$PG_DB' AND pid <> pg_backend_pid();" >/dev/null
  prod_compose exec -T prod-postgres psql -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$PG_DB\";" \
    -c "CREATE DATABASE \"$PG_DB\" OWNER \"$PG_USER\" TEMPLATE template0 ENCODING 'UTF8';"
  prod_compose exec -T prod-postgres pg_restore \
    --no-owner --no-privileges --role="$PG_USER" --exit-on-error --single-transaction \
    -U "$PG_USER" -d "$PG_DB" <"$RESTORE_FILE"
  prod_compose exec -T prod-postgres psql -U "$PG_USER" -d "$PG_DB" -c "ANALYZE;" >/dev/null
  log_ok "Restore completed cleanly. Review state and start services with deploy-production.sh --deploy."
  exit 0
fi

install -d -m 700 "$PROD_PG_BACKUP_DIR"
CID="$(prod_container_id prod-postgres)"
[[ -n "$CID" ]] || die "prod-postgres container is not running"

TS="$(date -u +%Y%m%dT%H%M%SZ)"
SAFE_LABEL="$(printf '%s' "$LABEL" | tr -cd 'A-Za-z0-9_-')"
BASE="astro_prod_${PG_DB}_${SAFE_LABEL:-manual}_${TS}"
OUT_FILE="$PROD_PG_BACKUP_DIR/${BASE}.dump"
SUM_FILE="${OUT_FILE}.sha256"
META_FILE="${OUT_FILE}.meta"

log_step "Creating PostgreSQL backup ($OUT_FILE)"
umask 077
if ! prod_compose exec -T prod-postgres pg_dump \
  --format=custom --compress=6 --no-owner --no-privileges \
  -U "$PG_USER" -d "$PG_DB" >"$OUT_FILE"; then
  rm -f "$OUT_FILE" "$SUM_FILE" "$META_FILE"
  die "pg_dump failed while creating $OUT_FILE"
fi
chmod 600 "$OUT_FILE"

if [[ ! -s "$OUT_FILE" ]]; then
  rm -f "$OUT_FILE" "$SUM_FILE" "$META_FILE"
  die "Created backup file is empty (0 bytes): $OUT_FILE"
fi

log_step "Verifying custom-format dump TOC via pg_restore --list"
if ! RESTORE_LIST="$(prod_compose exec -T prod-postgres pg_restore --list <"$OUT_FILE")" || [[ -z "${RESTORE_LIST//[[:space:]]/}" ]]; then
  rm -f "$OUT_FILE" "$SUM_FILE" "$META_FILE"
  die "pg_restore --list failed or returned an empty TOC for $OUT_FILE; corrupt backup removed."
fi
TOC_LINES="$(printf '%s\n' "$RESTORE_LIST" | wc -l | tr -d ' ')"
log_ok "pg_restore --list verified ($TOC_LINES TOC lines)"

(cd "$PROD_PG_BACKUP_DIR" && sha256sum "$(basename "$OUT_FILE")" >"$(basename "$SUM_FILE")")
chmod 600 "$SUM_FILE"
if ! (cd "$PROD_PG_BACKUP_DIR" && sha256sum -c "$(basename "$SUM_FILE")" >/dev/null); then
  rm -f "$OUT_FILE" "$SUM_FILE" "$META_FILE"
  die "SHA-256 checksum verification failed for $OUT_FILE"
fi
log_ok "SHA-256 checksum verified ($(awk '{print $1}' "$SUM_FILE"))"

PG_VER="$(prod_compose exec -T prod-postgres psql -U "$PG_USER" -d "$PG_DB" -At -c 'SHOW server_version;' 2>/dev/null || echo unknown)"
ROW_SUMMARY="$(prod_compose exec -T prod-postgres psql -U "$PG_USER" -d "$PG_DB" -At -F '=' -c "
  SELECT tablename, (xpath('/row/cnt/text()', xml_count))[1]::text
  FROM (
    SELECT table_name AS tablename,
           query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '') AS xml_count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      AND table_name IN ('users','orders','order_items','reports','consultation_bookings','payment_transactions','invoices','invoice_counters','digital_product_entitlements')
  ) t ORDER BY tablename;
" 2>/dev/null || echo 'empty_or_uninitialized')"

cat >"$META_FILE" <<EOF
timestamp_utc=$TS
label=${SAFE_LABEL:-manual}
database=$PG_DB
postgres_version=$PG_VER
size_bytes=$(wc -c <"$OUT_FILE" | tr -d ' ')
sha256=$(awk '{print $1}' "$SUM_FILE")
sha256_verified=true
pg_restore_list_verified=true
pg_restore_toc_lines=$TOC_LINES
row_counts:
$ROW_SUMMARY
EOF
chmod 600 "$META_FILE"

if (( KEEP_EXPLICIT == 1 && KEEP_COUNT > 0 )); then
  mapfile -t old_dumps < <(ls -1t "$PROD_PG_BACKUP_DIR"/astro_prod_*.dump 2>/dev/null | tail -n +"$((KEEP_COUNT + 1))" || true)
  for old in "${old_dumps[@]}"; do
    rm -f "$old" "${old}.sha256" "${old}.meta"
  done
else
  log_info "Retaining all existing PostgreSQL backups (pass --keep N explicitly to prune older dumps)"
fi

log_ok "Backup saved: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
