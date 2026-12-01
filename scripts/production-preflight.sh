#!/usr/bin/env bash
# =============================================================================
# Astro Sushil PRODUCTION preflight check (STRICTLY READ-ONLY).
#
# Inspects VPS readiness, Docker/Compose, RAM, swap, disk, ports, the Docker
# Caddy container (astrosushil-staging-caddy) and its mounted Caddyfile, plus
# all legacy backend/worker containers capable of writing to MongoDB.
# Never prints secret values.
#
# Usage:
#   sudo ./scripts/production-preflight.sh [--min-ram-gib 4] [--min-disk-gib 20] [--skip-writer-inspect]
#
# Exit codes: 0 = PASS, 1 = FAIL, 2 = WARN only.
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/production-common.sh
source "$SCRIPT_DIR/lib/production-common.sh"

MIN_RAM_GIB=4
REC_RAM_GIB=8
MIN_DISK_GIB=20
REC_DISK_GIB=40
SKIP_WRITER_INSPECT=0

while (($#)); do
  case "$1" in
    --min-ram-gib) MIN_RAM_GIB="${2:?}"; shift 2 ;;
    --rec-ram-gib) REC_RAM_GIB="${2:?}"; shift 2 ;;
    --min-disk-gib) MIN_DISK_GIB="${2:?}"; shift 2 ;;
    --rec-disk-gib) REC_DISK_GIB="${2:?}"; shift 2 ;;
    --skip-writer-inspect) SKIP_WRITER_INSPECT=1; shift ;;
    -h|--help) print_script_help "$0"; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

PASS=0; WARN=0; FAIL=0
pass() { PASS=$((PASS + 1)); printf 'PASS  %s\n' "$*"; }
warn() { WARN=$((WARN + 1)); printf 'WARN  %s\n' "$*"; }
fail() { FAIL=$((FAIL + 1)); printf 'FAIL  %s\n' "$*"; }
info() { printf 'INFO  %s\n' "$*"; }
section() { printf '\n## %s\n' "$*"; }
gib() { awk -v k="$1" 'BEGIN { printf "%.1f", k / 1048576 }'; }

section "System & Compute"
if [[ -r /etc/os-release ]]; then
  info "OS: $(. /etc/os-release && printf '%s' "${PRETTY_NAME:-unknown}")"
fi
info "Kernel: $(uname -r) ($(uname -m))"
CPUS="$(nproc 2>/dev/null || echo 1)"
if (( CPUS >= 4 )); then pass "CPU cores: $CPUS (>= 4)"; elif (( CPUS >= 2 )); then warn "CPU cores: $CPUS (4+ recommended)"; else fail "CPU cores: $CPUS"; fi

mem_kib() { awk -v k="$1" '$1 == k":" { print $2 }' /proc/meminfo; }
MEM_TOTAL="$(mem_kib MemTotal)"; MEM_AVAIL="$(mem_kib MemAvailable)"; SWAP_TOTAL="$(mem_kib SwapTotal)"
info "RAM total $(gib "$MEM_TOTAL") GiB, available $(gib "$MEM_AVAIL") GiB, swap $(gib "$SWAP_TOTAL") GiB"
if (( MEM_AVAIL >= REC_RAM_GIB * 1048576 )); then
  pass "Available RAM $(gib "$MEM_AVAIL") GiB >= ${REC_RAM_GIB} GiB recommended"
elif (( MEM_AVAIL >= MIN_RAM_GIB * 1048576 )); then
  warn "Available RAM $(gib "$MEM_AVAIL") GiB >= ${MIN_RAM_GIB} GiB minimum (below ${REC_RAM_GIB} GiB recommended)"
else
  fail "Available RAM $(gib "$MEM_AVAIL") GiB < ${MIN_RAM_GIB} GiB minimum"
fi
if (( SWAP_TOTAL == 0 )); then
  warn "No swap configured (recommended safety net against XeLaTeX OOM spikes)"
else
  pass "Swap configured: $(gib "$SWAP_TOTAL") GiB"
fi

section "Disk"
disk_free_kib() { df -Pk "$1" 2>/dev/null | awk 'NR == 2 { print $4 }'; }
nearest_existing() { local p="$1"; while [[ ! -e "$p" && "$p" != "/" ]]; do p="$(dirname "$p")"; done; printf '%s' "$p"; }
check_disk() {
  local label="$1" path="$2" free
  path="$(nearest_existing "$path")"
  free="$(disk_free_kib "$path")"
  [[ -n "$free" ]] || { warn "$label ($path): unreadable"; return; }
  if (( free >= REC_DISK_GIB * 1048576 )); then pass "$label ($path): $(gib "$free") GiB free"
  elif (( free >= MIN_DISK_GIB * 1048576 )); then warn "$label ($path): $(gib "$free") GiB free (below ${REC_DISK_GIB} GiB recommended)"
  else fail "$label ($path): $(gib "$free") GiB free (< ${MIN_DISK_GIB} GiB minimum)"; fi
}
check_disk "Repo / workspace" "$REPO_ROOT"
check_disk "PROD_ROOT" "$PROD_ROOT"

section "Docker, Caddy Container & Legacy Backend Inventory"
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  pass "Docker daemon reachable ($(docker version --format '{{.Server.Version}}' 2>/dev/null || echo ok))"
  DOCKER_ROOT="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)"
  [[ -n "$DOCKER_ROOT" ]] && check_disk "Docker data-root" "$DOCKER_ROOT"
  if compose_version_ok; then
    pass "Docker Compose v$(compose_version)"
  else
    fail "Docker Compose v2.17+ required (found '$(compose_version || true)')"
  fi

  CADDY_FOUND="$(caddy_inspect_field found || true)"
  CADDY_RUN="$(caddy_inspect_field running || true)"
  CADDY_HOST_CFG="$(caddy_inspect_field caddyfile_host_path || true)"
  CADDY_VOLS="$(caddy_inspect_field volumes || true)"
  CADDY_NET_MODE="$(caddy_inspect_field network_mode || true)"
  CADDY_NETS="$(caddy_inspect_field networks || true)"
  CADDY_UPSTREAMS="$(caddy_inspect_field prod_upstreams || true)"

  if [[ "$CADDY_FOUND" == "True" || "$CADDY_FOUND" == "true" ]]; then
    if [[ "$CADDY_RUN" == "True" || "$CADDY_RUN" == "true" ]]; then
      pass "Docker Caddy container '$CADDY_CONTAINER' is running (network_mode=$CADDY_NET_MODE, networks=$CADDY_NETS)"
    else
      fail "Docker Caddy container '$CADDY_CONTAINER' exists but is NOT running"
    fi
    if [[ -n "$CADDY_HOST_CFG" && -f "$CADDY_HOST_CFG" ]]; then
      pass "Active Caddyfile mount detected: $CADDY_HOST_CFG"
    else
      fail "Could not resolve host Caddyfile mount for $CADDY_CONTAINER (found='${CADDY_HOST_CFG:-none}')"
    fi
    info "Caddy persistent volumes: ${CADDY_VOLS:-none}"
    info "Current Astro Sushil upstreams in Caddyfile: ${CADDY_UPSTREAMS:-none}"
    if docker exec "$CADDY_CONTAINER" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
      pass "Current mounted Caddyfile passes 'caddy validate' inside $CADDY_CONTAINER"
    else
      warn "Current Caddyfile failed 'caddy validate' inside $CADDY_CONTAINER"
    fi
  else
    fail "Docker Caddy container '$CADDY_CONTAINER' not found (override with CADDY_CONTAINER=...)"
  fi

  if (( SKIP_WRITER_INSPECT == 1 )); then
    info "Skipping legacy MongoDB-writer inspection (--skip-writer-inspect)"
  else
    info "Classified Docker container inventory:"
    python3 "$SCRIPT_DIR/lib/vps_inspect.py" | sed 's/^/  /'
    if WRITERS="$(python3 "$SCRIPT_DIR/lib/vps_inspect.py" --mongo-writers)"; then
      if [[ -n "$WRITERS" ]]; then
        warn "Active containers capable of MongoDB/BullMQ writes (must be frozen before final Mongo dump):"
        printf '%s\n' "$WRITERS" | sed 's/^/  /'
      else
        pass "No active legacy MongoDB-writer containers running"
      fi
    else
      fail "Failed to inspect active MongoDB/BullMQ writer containers"
    fi
  fi
else
  fail "Docker daemon not reachable"
fi

section "Ports & Loopback Isolation"
for p in 80 443; do
  if port_in_use "$p"; then info "Port $p is listening (expected for Caddy)"; else warn "Port $p is not listening"; fi
done

W_PORT="$(env_file_get "$PROD_ENV_DIR/build.env" PROD_WEBSITE_PORT 2>/dev/null || echo 28080)"
A_PORT="$(env_file_get "$PROD_ENV_DIR/build.env" PROD_ADMIN_PORT 2>/dev/null || echo 28081)"
API_PORT="$(env_file_get "$PROD_ENV_DIR/build.env" PROD_API_PORT 2>/dev/null || echo 28082)"
for p in "$W_PORT" "$A_PORT" "$API_PORT"; do
  if port_in_use "$p"; then
    if port_used_by_prod "$p"; then
      pass "Loopback port $p is held by astro_production"
    else
      fail "Loopback port $p is already in use by another process"
    fi
  else
    pass "Loopback port $p is free"
  fi
done

section "Repository & Production Configuration"
for f in "$PROD_COMPOSE_FILE" \
         "$REPO_ROOT/apps/api/Dockerfile" \
         "$REPO_ROOT/apps/admin/Dockerfile" \
         "$REPO_ROOT/apps/website/Dockerfile" \
         "$REPO_ROOT/infrastructure/production/caddy/astro-production.caddy.example" \
         "$REPO_ROOT/infrastructure/testing/sql/verify-database.sql"; do
  [[ -f "$f" ]] && pass "Found $(basename "$f")" || fail "Missing required file: $f"
done

if [[ -d "$PROD_ROOT" ]]; then
  info "PROD_ROOT=$PROD_ROOT exists"
  if validate_production_env >/dev/null 2>&1; then
    pass "Production env files ($PROD_ENV_DIR/{build,postgres,api}.env) valid"
  else
    warn "Production env files missing or incomplete under $PROD_ENV_DIR"
  fi
  if [[ -f "$MIGRATION_STATE_FILE" ]]; then
    info "Migration state marker: $(env_file_get "$MIGRATION_STATE_FILE" MIGRATION_STATUS || echo unknown)"
  else
    info "Migration state marker not present (one-time MongoDB import pending)"
  fi
else
  warn "PROD_ROOT=$PROD_ROOT does not exist yet (created during setup/deploy)"
fi

printf '\nSummary: %d PASS, %d WARN, %d FAIL\n' "$PASS" "$WARN" "$FAIL"
if (( FAIL > 0 )); then exit 1; elif (( WARN > 0 )); then exit 2; else exit 0; fi
