#!/usr/bin/env bash
# =============================================================================
# Astro Sushil PRODUCTION - One-Command Deployment Orchestrator.
#
# Integrates with the existing Docker Caddy container (astrosushil-staging-caddy,
# mounted Caddyfile e.g. /opt/astrosushil/staging/Caddyfile, and volumes
# astrosushil-caddy-data / astrosushil-caddy-config).
#
# Supports:
#   --preflight      Inspect VPS, Docker Caddy & legacy containers (read-only)
#   --dry-run        Validate env/files/Caddy and print planned actions
#   --prepare        Stage 1: preflight, build images, start Postgres+Redis, apply & verify Prisma schema (no apps, no Mongo migration, no Caddy changes)
#   --migrate-only   Start DB, build tooling, run guarded MongoDB -> PG migration only
#   --deploy         Full idempotent production deployment & update
#   --rollback       Restore previous Caddyfile routing, stop prod stack, restart frozen legacy containers
#
# Additional flags:
#   --skip-build     Reuse existing built Docker images
#   --yes            Auto-confirm non-destructive prompts
#   -h, --help       Show this help
#
# Never runs `docker compose down -v`. Never deletes volumes or MongoDB backups.
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/production-common.sh
source "$SCRIPT_DIR/lib/production-common.sh"

MODE=""
SKIP_BUILD=0
ASSUME_YES=0
export ASSUME_YES

while (($#)); do
  case "$1" in
    --preflight) MODE="preflight"; shift ;;
    --dry-run) MODE="dry-run"; shift ;;
    --prepare) MODE="prepare"; shift ;;
    --migrate-only) MODE="migrate-only"; shift ;;
    --deploy) MODE="deploy"; shift ;;
    --rollback) MODE="rollback"; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) print_script_help "$0"; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

[[ -n "$MODE" ]] || die "Specify one action: --preflight | --dry-run | --prepare | --migrate-only | --deploy | --rollback"

if [[ -f "$PROD_ROOT/overrides/webinar-admin-only.yml" ]] &&
   [[ "$MODE" == "prepare" || "$MODE" == "migrate-only" || "$MODE" == "deploy" ]]; then
  die "Standard deployment is blocked: it does not preserve the active guest-checkout and webinar configuration. Review the integrated deployment before continuing."
fi

assert_safe_prod_root

if [[ "$MODE" == "preflight" ]]; then
  exec "$SCRIPT_DIR/production-preflight.sh"
fi

# Rollback: restore backed-up mounted Caddyfile, reload Caddy container, stop prod stack,
# and restart any legacy containers recorded in FROZEN_LEGACY_LIST.
if [[ "$MODE" == "rollback" ]]; then
  require_docker
  log_step "Rollback: restoring mounted Caddyfile on $CADDY_CONTAINER and stopping astro_production"
  confirm_phrase "ROLLBACK ASTRO PRODUCTION"

  CADDY_HOST_CFG="$(caddy_inspect_field caddyfile_host_path || true)"
  CADDY_CONT_CFG="$(caddy_inspect_field caddyfile_container_path || echo /etc/caddy/Caddyfile)"
  BACKUP_CFG="$PROD_ROLLBACK_DIR/Caddyfile.pre-prod"

  if [[ -n "$CADDY_HOST_CFG" && -f "$BACKUP_CFG" ]]; then
    validate_caddyfile_in_container "$BACKUP_CFG" || die "Backup Caddyfile $BACKUP_CFG failed validation; aborting overwrite."
    cp -a "$BACKUP_CFG" "$CADDY_HOST_CFG"
    reload_caddy_in_container "$CADDY_CONT_CFG"
    log_ok "Restored $CADDY_HOST_CFG and reloaded $CADDY_CONTAINER"
  else
    log_warn "No Caddyfile backup ($BACKUP_CFG) or mounted Caddyfile path ($CADDY_HOST_CFG) found; verify Caddy manually."
  fi

  log_step "Stopping astro_production containers (volumes preserved)"
  prod_compose stop || true

  if [[ -f "$FROZEN_LEGACY_LIST" && -s "$FROZEN_LEGACY_LIST" ]]; then
    log_step "Legacy containers recorded during maintenance freeze:"
    cat "$FROZEN_LEGACY_LIST"
    if confirm_yes "Restart the frozen legacy containers listed above?"; then
      ROLLBACK_START_FAILS=0
      while IFS= read -r cname; do
        [[ -n "$cname" ]] || continue
        if docker start "$cname" >/dev/null 2>&1; then
          log_ok "Restarted legacy container: $cname"
        else
          log_warn "Failed to restart recorded container: $cname"
          ROLLBACK_START_FAILS=$((ROLLBACK_START_FAILS + 1))
        fi
      done <"$FROZEN_LEGACY_LIST"
      (( ROLLBACK_START_FAILS == 0 )) || die "Rollback restarted Caddy but $ROLLBACK_START_FAILS legacy container(s) failed to start."
    fi
  fi

  log_ok "Rollback complete. TLS volumes (astrosushil-caddy-data) and prod_pgdata were preserved. See ROLLBACK.md."
  exit 0
fi

# Validate prerequisites & env for dry-run / prepare / migrate-only / deploy
require_docker
require_cmd curl openssl
PREFLIGHT_ARGS=()
if [[ "$MODE" == "prepare" ]]; then
  PREFLIGHT_ARGS+=(--skip-writer-inspect)
fi
"$SCRIPT_DIR/production-preflight.sh" "${PREFLIGHT_ARGS[@]}" || {
  rc=$?
  (( rc == 2 )) || die "Preflight failed with FAIL checks. Fix them before continuing."
  log_warn "Preflight finished with warnings; continuing."
}
validate_production_env

BUILD_ENV="$PROD_ENV_DIR/build.env"
PROD_DOMAIN="$(env_file_get "$BUILD_ENV" PROD_DOMAIN)"
PROD_ADMIN_DOMAIN="$(env_file_get "$BUILD_ENV" PROD_ADMIN_DOMAIN)"
PROD_API_DOMAIN="$(env_file_get "$BUILD_ENV" PROD_API_DOMAIN)"
W_PORT="$(env_file_get "$BUILD_ENV" PROD_WEBSITE_PORT || echo 28080)"
A_PORT="$(env_file_get "$BUILD_ENV" PROD_ADMIN_PORT || echo 28081)"
API_PORT="$(env_file_get "$BUILD_ENV" PROD_API_PORT || echo 28082)"

CADDY_HOST_CFG=""
CADDY_CONT_CFG="/etc/caddy/Caddyfile"
CADDY_NET_MODE=""
UP_WEB=""
UP_ADMIN=""
UP_API=""
if [[ "$MODE" == "dry-run" || "$MODE" == "deploy" ]]; then
  CADDY_HOST_CFG="$(caddy_inspect_field caddyfile_host_path || true)"
  CADDY_CONT_CFG="$(caddy_inspect_field caddyfile_container_path || echo /etc/caddy/Caddyfile)"
  CADDY_NET_MODE="$(caddy_inspect_field network_mode || true)"
  [[ -n "$CADDY_HOST_CFG" && -f "$CADDY_HOST_CFG" ]] || die "Could not detect active mounted Caddyfile for $CADDY_CONTAINER"

  if [[ "$CADDY_NET_MODE" == "host" ]]; then
    UP_WEB="127.0.0.1:${W_PORT}"
    UP_ADMIN="127.0.0.1:${A_PORT}"
    UP_API="127.0.0.1:${API_PORT}"
  else
    UP_WEB="prod-website:80"
    UP_ADMIN="prod-admin:3000"
    UP_API="prod-api:3000"
  fi
fi

MIGRATION_DONE=0
if [[ -f "$MIGRATION_STATE_FILE" ]] && [[ "$(env_file_get "$MIGRATION_STATE_FILE" MIGRATION_STATUS || true)" == "COMPLETED" ]]; then
  MIGRATION_DONE=1
fi

if [[ "$MODE" == "dry-run" ]]; then
  log_step "DRY RUN — Planned actions (no changes made)"
  info_line() { printf '  - %s\n' "$*"; }
  info_line "PROD_ROOT: $PROD_ROOT"
  info_line "Caddy container: $CADDY_CONTAINER (mount=$CADDY_HOST_CFG -> $CADDY_CONT_CFG, network_mode=$CADDY_NET_MODE)"
  info_line "Caddy upstreams to configure: website=$UP_WEB, admin=$UP_ADMIN, api=$UP_API"
  info_line "Domains: website=$PROD_DOMAIN, admin=$PROD_ADMIN_DOMAIN, api=$PROD_API_DOMAIN"
  info_line "Build images: $([[ $SKIP_BUILD -eq 1 ]] && echo 'SKIP (--skip-build)' || echo 'prod-api, prod-admin, prod-website')"
  info_line "Start persistent infra: prod-postgres (prod_pgdata), prod-redis (prod_redisdata)"
  info_line "Run Prisma migrate deploy via prod-migrate"
  info_line "MongoDB migration status: $([[ $MIGRATION_DONE -eq 1 ]] && echo 'ALREADY COMPLETED (will skip Mongo import)' || echo 'PENDING (will run guarded migrate-production-from-mongo.sh)')"
  info_line "Start runtime: prod-api, prod-worker (separate), prod-admin, prod-website"
  prod_compose config >/dev/null && log_ok "docker-compose.production.yml resolved cleanly"
  exit 0
fi

install -d -m 700 "$PROD_DATA_DIR" "$PROD_PG_BACKUP_DIR" "$PROD_MONGO_BACKUP_DIR" "$PROD_LOG_DIR" "$PROD_CADDY_DIR" "$PROD_ROLLBACK_DIR"

# 1. Build packages / production Docker images
if (( SKIP_BUILD == 0 )); then
  if [[ "$MODE" == "migrate-only" ]]; then
    log_step "Building production image (prod-api)"
    prod_compose build prod-api
  else
    log_step "Building production images (prod-api, prod-admin, prod-website)"
    prod_compose build prod-api prod-admin prod-website
  fi
fi

# 2. Start PostgreSQL and Redis with persistent named volumes
log_step "Starting prod-postgres and prod-redis"
prod_compose up -d prod-postgres prod-redis
wait_prod_service_healthy prod-postgres 120
wait_prod_service_healthy prod-redis 60

# 3. Apply Prisma migrations
log_step "Applying Prisma migrations"
prod_compose --profile tools run --rm prod-migrate npx prisma migrate deploy --schema prisma/schema.prisma

if [[ "$MODE" == "prepare" ]]; then
  log_step "Verifying PostgreSQL connectivity, schema state, and Redis readiness"
  PG_ENV="$PROD_ENV_DIR/postgres.env"
  PG_USER="$(env_file_get "$PG_ENV" POSTGRES_USER)"
  PG_DB="$(env_file_get "$PG_ENV" POSTGRES_DB)"

  PG_VER="$(prod_compose exec -T prod-postgres psql -X -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -At -c "SHOW server_version;")" \
    || die "PostgreSQL connectivity check failed during --prepare"
  EXPECTED_MIGRATIONS="$(find "$REPO_ROOT/apps/api/prisma/migrations" -mindepth 2 -maxdepth 2 -name migration.sql | wc -l | tr -d ' ')"
  SCHEMA_STATS="$(prod_compose exec -T prod-postgres psql -X -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -At -F '|' -c "
    SELECT
      (SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM _prisma_migrations),
      (SELECT count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) FROM _prisma_migrations),
      (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE');
  ")" || die "PostgreSQL schema verification query failed during --prepare"

  IFS='|' read -r APPLIED_MIGRATIONS FAILED_MIGRATIONS TABLE_COUNT <<<"$SCHEMA_STATS"
  (( FAILED_MIGRATIONS == 0 )) || die "Detected $FAILED_MIGRATIONS failed Prisma migration(s) in _prisma_migrations"
  (( APPLIED_MIGRATIONS == EXPECTED_MIGRATIONS )) || die "Applied Prisma migrations ($APPLIED_MIGRATIONS) != expected ($EXPECTED_MIGRATIONS)"
  (( TABLE_COUNT > 0 )) || die "No tables found in PostgreSQL public schema after migrate deploy"

  prod_compose --profile tools run --rm prod-migrate npx prisma migrate status --schema prisma/schema.prisma \
    || die "prisma migrate status failed during --prepare"

  REDIS_PING="$(prod_compose exec -T prod-redis redis-cli ping | tr -d '\r\n')"
  [[ "$REDIS_PING" == "PONG" ]] || die "Redis ping failed during --prepare (got '$REDIS_PING')"

  RUNNING_SVCS="$(prod_compose ps --services --status running 2>/dev/null | tr '\n' ' ' | sed 's/ *$//')"
  for app_svc in prod-api prod-worker prod-admin prod-website; do
    if [[ " $RUNNING_SVCS " == *" $app_svc "* ]]; then
      die "Unexpected application service '$app_svc' is running after --prepare"
    fi
  done

  log_step "Production Preparation Summary (--prepare)"
  cat <<EOF
  Status                  : READY FOR STAGE 2 / STAGE 3
  PostgreSQL              : connected (version=$PG_VER, db=$PG_DB)
  Prisma Schema           : verified ($APPLIED_MIGRATIONS/$EXPECTED_MIGRATIONS migrations applied, $TABLE_COUNT public tables)
  Redis                   : connected (PING=$REDIS_PING)
  Images Prepared         : $([[ $SKIP_BUILD -eq 1 ]] && echo 'reused (--skip-build)' || echo 'prod-api, prod-admin, prod-website')
  Running Services        : ${RUNNING_SVCS:-prod-postgres prod-redis}
  Application Services    : NOT started (prod-api, prod-worker, prod-admin, prod-website remain stopped)
  Public Caddy Routing    : UNTOUCHED (no Caddyfile changes, no prod_edge attachment)
  Legacy MongoDB Writers  : UNTOUCHED (not inspected, frozen, or stopped)
  MongoDB Data Migration  : NOT run

Next Stages:
  Stage 2: Privately verify PostgreSQL and Redis state on the VPS.
  Stage 3: Run ./scripts/backup-postgres.sh --label pre-migration && ./scripts/migrate-production-from-mongo.sh
  Stage 4/5: Run ./scripts/deploy-production.sh --deploy --skip-build (confirms Caddy cutover interactively).
EOF
  exit 0
fi

# 4. Run guarded one-time MongoDB migration if not yet completed
if (( MIGRATION_DONE == 0 )); then
  log_step "One-time MongoDB -> PostgreSQL migration not yet completed; launching guarded workflow"
  "$SCRIPT_DIR/migrate-production-from-mongo.sh"
else
  log_ok "One-time MongoDB migration already COMPLETED ($MIGRATION_STATE_FILE); skipping Mongo import."
fi

if [[ "$MODE" == "migrate-only" ]]; then
  log_ok "--migrate-only complete. Public traffic and Caddy routing were not touched."
  exit 0
fi

# 5. Start API and Worker separately
log_step "Starting prod-api and prod-worker"
prod_compose up -d prod-api
wait_prod_service_healthy prod-api 120
prod_compose up -d prod-worker
wait_prod_service_healthy prod-worker 120

# 6. Start Website and Admin
log_step "Starting prod-website and prod-admin"
prod_compose up -d prod-website prod-admin
wait_prod_service_healthy prod-website 60
wait_prod_service_healthy prod-admin 90

# 7. Verify loopback health endpoints
log_step "Verifying loopback service health checks"
curl -fsS --max-time 5 "http://127.0.0.1:${API_PORT}/health" >/dev/null || die "prod-api /health failed on 127.0.0.1:${API_PORT}"
READY_JSON="$(curl -fsS --max-time 10 "http://127.0.0.1:${API_PORT}/ready")" || die "prod-api /ready failed"
log_ok "API /ready -> $READY_JSON"
curl -fsS --max-time 5 "http://127.0.0.1:${W_PORT}/" >/dev/null || die "prod-website check failed on 127.0.0.1:${W_PORT}"
log_ok "Website loopback 127.0.0.1:${W_PORT} OK"
ADMIN_CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${A_PORT}/")"
(( ADMIN_CODE < 500 )) || die "prod-admin returned HTTP $ADMIN_CODE"
log_ok "Admin loopback 127.0.0.1:${A_PORT} HTTP $ADMIN_CODE OK"

# 8. Connect Caddy container to prod_edge (if bridge mode) and verify reachability
ensure_caddy_connected_to_prod_edge

# 9. Render, merge, validate inside Caddy container, and reload mounted Caddyfile
log_step "Preparing safe Caddyfile update for $CADDY_CONTAINER ($CADDY_HOST_CFG)"
CADDY_TEMPLATE="$REPO_ROOT/infrastructure/production/caddy/astro-production.caddy.example"
CADDY_SNIPPET="$PROD_CADDY_DIR/astro-production.caddy"
CADDY_CANDIDATE="$PROD_CADDY_DIR/Caddyfile.candidate"

sed \
  -e "s|__PROD_DOMAIN__|$PROD_DOMAIN|g" \
  -e "s|__PROD_ADMIN_DOMAIN__|$PROD_ADMIN_DOMAIN|g" \
  -e "s|__PROD_API_DOMAIN__|$PROD_API_DOMAIN|g" \
  -e "s|__PROD_WEBSITE_UPSTREAM__|$UP_WEB|g" \
  -e "s|__PROD_ADMIN_UPSTREAM__|$UP_ADMIN|g" \
  -e "s|__PROD_API_UPSTREAM__|$UP_API|g" \
  "$CADDY_TEMPLATE" >"$CADDY_SNIPPET"
chmod 644 "$CADDY_SNIPPET"

TARGET_DOMAINS="${PROD_DOMAIN},www.${PROD_DOMAIN},${PROD_ADMIN_DOMAIN},${PROD_API_DOMAIN}"
python3 "$SCRIPT_DIR/lib/caddyfile_manager.py" \
  --caddyfile "$CADDY_HOST_CFG" \
  --prod-snippet "$CADDY_SNIPPET" \
  --out "$CADDY_CANDIDATE" \
  --domains "$TARGET_DOMAINS"

log_step "Validating candidate Caddyfile inside $CADDY_CONTAINER before applying"
validate_caddyfile_in_container "$CADDY_CANDIDATE" \
  || die "Candidate Caddyfile failed validation inside $CADDY_CONTAINER. Mounted $CADDY_HOST_CFG was NOT modified."
log_ok "Candidate Caddyfile passed validation inside $CADDY_CONTAINER"

if confirm_yes "Back up $CADDY_HOST_CFG, update Astro Sushil blocks, and reload $CADDY_CONTAINER?"; then
  TS_BAK="$(date -u +%Y%m%dT%H%M%SZ)"
  if [[ ! -f "$PROD_ROLLBACK_DIR/Caddyfile.pre-prod" ]]; then
    cp -a "$CADDY_HOST_CFG" "$PROD_ROLLBACK_DIR/Caddyfile.pre-prod"
  fi
  cp -a "$CADDY_HOST_CFG" "$PROD_ROLLBACK_DIR/Caddyfile.bak.${TS_BAK}"
  cp -a "$CADDY_CANDIDATE" "$CADDY_HOST_CFG"

  if reload_caddy_in_container "$CADDY_CONT_CFG"; then
    log_ok "Caddy reloaded cleanly ($CADDY_CONTAINER)"
  else
    log_error "Caddy reload failed! Restoring $PROD_ROLLBACK_DIR/Caddyfile.bak.${TS_BAK}"
    cp -a "$PROD_ROLLBACK_DIR/Caddyfile.bak.${TS_BAK}" "$CADDY_HOST_CFG"
    reload_caddy_in_container "$CADDY_CONT_CFG" || true
    exit 1
  fi
else
  log_info "Skipped live Caddy update. Validated candidate saved at $CADDY_CANDIDATE."
fi

# 10. Print URLs & mandatory post-deploy checklist
log_step "Deployment Summary & Post-Cutover Checklist"
cat <<EOF
  Website : https://${PROD_DOMAIN}
  Admin   : https://${PROD_ADMIN_DOMAIN}
  API     : https://${PROD_API_DOMAIN}/health

Mandatory Post-Cutover Checks (Human / Super Admin):
  1. Initialize GST invoice counter in Admin -> Invoices (or POST /api/v1/admin/invoices/counter/initialize).
  2. Verify historical report downloads & digital download links (signed S3 URLs).
  3. Verify consultation working hours & active consultation types in Admin -> Availability / Consultation Types.
  4. Verify Razorpay live webhook target points to https://${PROD_API_DOMAIN}/api/v1/webhooks/razorpay.
  5. Test OTP login on https://${PROD_DOMAIN}, Admin login on https://${PROD_ADMIN_DOMAIN}, Free Kundli, and Match-Making.
EOF
