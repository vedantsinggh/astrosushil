# shellcheck shell=bash
# =============================================================================
# Astro Sushil PRODUCTION deployment - shared shell helpers.
#
# Never sources env files directly; parses KEY=VALUE safely.
# Never prints secret values. Never calls `docker compose down -v` or prune.
# =============================================================================

if [[ -n "${_ASTRO_PROD_COMMON_LOADED:-}" ]]; then
  return 0
fi
_ASTRO_PROD_COMMON_LOADED=1

PROD_COMMON_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_SCRIPTS_DIR="$(cd "$PROD_COMMON_DIR/.." && pwd)"
REPO_ROOT="$(cd "$PROD_SCRIPTS_DIR/.." && pwd)"

PROD_ROOT="${PROD_ROOT:-/opt/astro-sushil/production}"
while [[ "$PROD_ROOT" == */ && "$PROD_ROOT" != "/" ]]; do PROD_ROOT="${PROD_ROOT%/}"; done
export PROD_ROOT

PROD_PROJECT="astro_production"
PROD_COMPOSE_FILE="$REPO_ROOT/docker-compose.production.yml"
PROD_ENV_DIR="$PROD_ROOT/env"
PROD_DATA_DIR="$PROD_ROOT/data"
PROD_BACKUP_DIR="$PROD_ROOT/backups"
PROD_PG_BACKUP_DIR="$PROD_BACKUP_DIR/postgres"
PROD_MONGO_BACKUP_DIR="$PROD_BACKUP_DIR/mongo"
PROD_LOG_DIR="$PROD_ROOT/logs"
PROD_CADDY_DIR="$PROD_ROOT/caddy"
PROD_ROLLBACK_DIR="$PROD_ROOT/rollback"
MIGRATION_STATE_FILE="$PROD_DATA_DIR/migration-state.env"
FROZEN_LEGACY_LIST="$PROD_ROLLBACK_DIR/frozen-legacy-containers.list"
CADDY_CONTAINER="${CADDY_CONTAINER:-astrosushil-staging-caddy}"
export CADDY_CONTAINER

if [[ -t 2 && -z "${NO_COLOR:-}" ]]; then
  _C_RED=$'\033[1;31m'; _C_YEL=$'\033[1;33m'; _C_GRN=$'\033[1;32m'; _C_BLU=$'\033[1;34m'; _C_OFF=$'\033[0m'
else
  _C_RED=""; _C_YEL=""; _C_GRN=""; _C_BLU=""; _C_OFF=""
fi

log_info()  { printf '%s[info]%s  %s\n' "$_C_BLU" "$_C_OFF" "$*" >&2; }
log_ok()    { printf '%s[ok]%s    %s\n' "$_C_GRN" "$_C_OFF" "$*" >&2; }
log_warn()  { printf '%s[warn]%s  %s\n' "$_C_YEL" "$_C_OFF" "$*" >&2; }
log_error() { printf '%s[error]%s %s\n' "$_C_RED" "$_C_OFF" "$*" >&2; }
log_step()  { printf '\n%s==> %s%s\n' "$_C_BLU" "$*" "$_C_OFF" >&2; }
die()       { log_error "$*"; exit 1; }

print_script_help() {
  local file="$1"
  awk 'NR == 1 { next } /^# =====/ { n++; if (n == 2) exit; next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$file"
}

assert_safe_prod_root() {
  case "$PROD_ROOT" in
    ""|"/"|"/opt"|"/opt/astro-sushil"|"/opt/astro-sushil/testing"|"/opt/astro-sushil/staging"|"/opt/astro-sushil/app"|"/opt/astro-sushil/shared")
      die "Unsafe PROD_ROOT='$PROD_ROOT'. Must be a dedicated directory such as /opt/astro-sushil/production."
      ;;
  esac
  if [[ "$PROD_ROOT" != /* ]]; then
    die "PROD_ROOT must be an absolute path: $PROD_ROOT"
  fi
}

require_cmd() {
  local c missing=()
  for c in "$@"; do command -v "$c" >/dev/null 2>&1 || missing+=("$c"); done
  (( ${#missing[@]} == 0 )) || die "Missing required command(s): ${missing[*]}"
}

compose_version() { docker compose version --short 2>/dev/null | sed 's/^v//'; }
compose_version_ok() {
  local v major minor
  v="$(compose_version)"
  [[ -n "$v" ]] || return 1
  major="${v%%.*}"; minor="${v#*.}"; minor="${minor%%.*}"
  [[ "$major" =~ ^[0-9]+$ && "$minor" =~ ^[0-9]+$ ]] || return 1
  (( major > 2 || (major == 2 && minor >= 17) ))
}

require_docker() {
  require_cmd docker python3
  docker info >/dev/null 2>&1 || die "Cannot talk to Docker daemon (run with sudo or add user to docker group)."
  compose_version_ok || die "Docker Compose v2.17+ is required (found: '$(compose_version || true)')."
}

confirm_phrase() {
  local expected="$1" reply=""
  if ! { : </dev/tty; } 2>/dev/null; then
    log_error "No interactive terminal (/dev/tty) available for confirmation."
    return 1
  fi
  printf '\nType exactly the following to continue:\n  %s\n> ' "$expected" >/dev/tty
  IFS= read -r reply </dev/tty || return 1
  if [[ "$reply" != "$expected" ]]; then
    log_error "Confirmation text did not match. Aborting without changes."
    return 1
  fi
  return 0
}

confirm_yes() {
  local question="$1" reply=""
  if [[ "${ASSUME_YES:-0}" == "1" ]]; then
    log_info "$question -> yes (--yes)"
    return 0
  fi
  if ! { : </dev/tty; } 2>/dev/null; then
    log_error "No interactive terminal for: $question (use --yes for non-destructive prompts)."
    return 1
  fi
  printf '%s [y/N] ' "$question" >/dev/tty
  IFS= read -r reply </dev/tty || return 1
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

# Safe KEY=VALUE parser (never evaluates shell expressions).
_env_parse_line() {
  local line="$1" key val
  line="${line%$'\r'}"
  [[ "$line" =~ ^[[:space:]]*$ || "$line" =~ ^[[:space:]]*# ]] && return 1
  line="${line#"${line%%[![:space:]]*}"}"
  [[ "$line" == export\ * ]] && line="${line#export }"
  [[ "$line" == *=* ]] || return 1
  key="${line%%=*}"; val="${line#*=}"
  key="${key%"${key##*[![:space:]]}"}"
  [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
  if [[ "$val" =~ ^\"(.*)\"[[:space:]]*$ ]]; then
    val="${BASH_REMATCH[1]}"
  elif [[ "$val" =~ ^\'(.*)\'[[:space:]]*$ ]]; then
    val="${BASH_REMATCH[1]}"
  else
    val="${val%%[[:space:]]#*}"
    val="${val%"${val##*[![:space:]]}"}"
  fi
  _ENV_KEY="$key"; _ENV_VAL="$val"
  return 0
}

env_file_get() {
  local file="$1" want="$2" line out="" found=1
  [[ -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    _env_parse_line "$line" || continue
    if [[ "$_ENV_KEY" == "$want" ]]; then out="$_ENV_VAL"; found=0; fi
  done <"$file"
  printf '%s' "$out"
  return $found
}

env_file_keys() {
  local file="$1" line
  [[ -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    _env_parse_line "$line" && printf '%s\n' "$_ENV_KEY"
  done <"$file"
  return 0
}

url_host() {
  local u="${1:-}"
  u="${u#*://}"; u="${u%%/*}"; u="${u%%\?*}"; u="${u%%#*}"; u="${u##*@}"
  if [[ "$u" == \[*\]* ]]; then u="${u%%]*}"; u="${u#[}"; else u="${u%%:*}"; fi
  u="${u%.}"
  printf '%s' "${u,,}"
}

is_placeholder_val() {
  local v="${1:-}"
  [[ "$v" == *"__SET_ME"* || "$v" == *"__GENERATE__"* || "$v" == "replace_with_"* || "$v" == "super_secret_"* || "$v" == "your_"* || "$v" == "rzp_live_your_"* ]]
}

prod_compose() {
  local build_env="$PROD_ENV_DIR/build.env"
  [[ -f "$PROD_COMPOSE_FILE" ]] || die "Missing $PROD_COMPOSE_FILE"
  [[ -f "$build_env" ]] || die "Missing $build_env (copy from infrastructure/production/env/build.env.example)"
  PROD_ROOT="$PROD_ROOT" docker compose \
    --project-name "$PROD_PROJECT" \
    --env-file "$build_env" \
    -f "$PROD_COMPOSE_FILE" \
    -f "$PROD_ROOT/overrides/api-runtime.yml" \
    -f "$PROD_ROOT/overrides/worker-runtime.yml" \
    -f "$PROD_ROOT/overrides/interakt-runtime.yml" "$@"
}

prod_container_id() {
  docker ps -q \
    --filter "label=com.docker.compose.project=$PROD_PROJECT" \
    --filter "label=com.docker.compose.service=$1" 2>/dev/null | head -n 1
}

wait_prod_service_healthy() {
  local svc="$1" timeout="${2:-120}" elapsed=0 cid status
  while (( elapsed < timeout )); do
    cid="$(prod_container_id "$svc")"
    if [[ -n "$cid" ]]; then
      status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
      if [[ "$status" == "healthy" || "$status" == "running" ]]; then
        log_ok "$svc is $status"
        return 0
      fi
      if [[ "$status" == "exited" || "$status" == "dead" ]]; then
        log_error "$svc exited unexpectedly (status=$status)"
        return 1
      fi
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  log_error "Timed out waiting for $svc to become healthy after ${timeout}s"
  return 1
}

port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\])${port}$"
  elif command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  else
    return 1
  fi
}

port_used_by_prod() {
  local port="$1" cid
  for cid in $(docker ps -q --filter "label=com.docker.compose.project=$PROD_PROJECT" 2>/dev/null); do
    if docker port "$cid" 2>/dev/null | grep -Eq ":${port}$"; then
      return 0
    fi
  done
  return 1
}

# -------------------------------------------------- Docker Caddy helpers ---

caddy_inspect_field() {
  local field="$1"
  CADDY_CONTAINER="$CADDY_CONTAINER" python3 - "$PROD_COMMON_DIR/vps_inspect.py" "$field" <<'PY'
import json, subprocess, sys
script, field = sys.argv[1], sys.argv[2]
out = subprocess.check_output(["python3", script, "--caddy-json"], text=True)
data = json.loads(out)
val = data.get(field)
if isinstance(val, list):
    print(",".join(str(x) for x in val))
elif val is None:
    print("")
else:
    print(val)
PY
}

validate_caddyfile_in_container() {
  local candidate_file="$1"
  local tmp_in_container="/tmp/Caddyfile.validate.$$"
  docker cp "$candidate_file" "${CADDY_CONTAINER}:${tmp_in_container}"
  local rc=0
  docker exec "$CADDY_CONTAINER" caddy validate --config "$tmp_in_container" --adapter caddyfile >/dev/null 2>&1 || rc=$?
  docker exec "$CADDY_CONTAINER" rm -f "$tmp_in_container" >/dev/null 2>&1 || true
  return "$rc"
}

reload_caddy_in_container() {
  local container_cfg="${1:-/etc/caddy/Caddyfile}"
  docker exec "$CADDY_CONTAINER" caddy reload --config "$container_cfg" --adapter caddyfile
}

ensure_caddy_connected_to_prod_edge() {
  local net_name="${PROD_PROJECT}_prod_edge"
  local net_mode nets
  net_mode="$(caddy_inspect_field network_mode)"
  if [[ "$net_mode" == "host" ]]; then
    log_info "Caddy ($CADDY_CONTAINER) runs in host network mode; no bridge attachment needed."
    return 0
  fi
  nets=",$(caddy_inspect_field networks),"
  if [[ "$nets" == *",$net_name,"* ]]; then
    log_ok "Caddy ($CADDY_CONTAINER) is already connected to $net_name"
    return 0
  fi
  log_step "Connecting Caddy container ($CADDY_CONTAINER) to network $net_name"
  docker network connect "$net_name" "$CADDY_CONTAINER"
  log_ok "Connected $CADDY_CONTAINER to $net_name"
}

# Validate production env files (build.env, postgres.env, api.env).
# Prints ONLY key names and diagnostics; never prints secret values.
validate_production_env() {
  local build_env="$PROD_ENV_DIR/build.env"
  local pg_env="$PROD_ENV_DIR/postgres.env"
  local api_env="$PROD_ENV_DIR/api.env"
  local errors=0 warnings=0 f key val

  for f in "$build_env" "$pg_env" "$api_env"; do
    if [[ ! -f "$f" ]]; then
      log_error "Missing env file: $f"
      errors=$((errors + 1))
    else
      while IFS= read -r key; do
        val="$(env_file_get "$f" "$key" || true)"
        if is_placeholder_val "$val"; then
          log_error "$f: $key still contains a placeholder value"
          errors=$((errors + 1))
        fi
      done < <(env_file_keys "$f")
    fi
  done
  (( errors == 0 )) || return 1

  local prod_domain admin_domain api_domain web_api admin_api w_port a_port api_port
  prod_domain="$(env_file_get "$build_env" PROD_DOMAIN || true)"
  admin_domain="$(env_file_get "$build_env" PROD_ADMIN_DOMAIN || true)"
  api_domain="$(env_file_get "$build_env" PROD_API_DOMAIN || true)"
  web_api="$(env_file_get "$build_env" PROD_WEBSITE_API_URL || true)"
  admin_api="$(env_file_get "$build_env" PROD_ADMIN_API_URL || true)"
  w_port="$(env_file_get "$build_env" PROD_WEBSITE_PORT || echo 28080)"
  a_port="$(env_file_get "$build_env" PROD_ADMIN_PORT || echo 28081)"
  api_port="$(env_file_get "$build_env" PROD_API_PORT || echo 28082)"

  [[ -n "$prod_domain" && -n "$admin_domain" && -n "$api_domain" ]] || {
    log_error "build.env: PROD_DOMAIN, PROD_ADMIN_DOMAIN, PROD_API_DOMAIN are all required"
    errors=$((errors + 1))
  }
  if [[ "$api_domain" != "api.astrosushil.com" && "$api_domain" != "backend.astrosushil.com" ]]; then
    log_warn "build.env: PROD_API_DOMAIN='$api_domain' (expected api.astrosushil.com or backend.astrosushil.com)"
    warnings=$((warnings + 1))
  fi
  [[ "$web_api" == https://*"/api/v1" ]] || {
    log_error "build.env: PROD_WEBSITE_API_URL must use https:// and end with /api/v1"
    errors=$((errors + 1))
  }
  [[ "$admin_api" == https://* && "$admin_api" != */api/v1 && "$admin_api" != */ ]] || {
    log_error "build.env: PROD_ADMIN_API_URL must be an https:// origin without /api/v1 or trailing slash"
    errors=$((errors + 1))
  }
  for p in "$w_port" "$a_port" "$api_port"; do
    [[ "$p" =~ ^[0-9]+$ && "$p" != "80" && "$p" != "443" ]] || {
      log_error "build.env: invalid loopback port '$p'"
      errors=$((errors + 1))
    }
  done

  local pg_user pg_db pg_pass
  pg_user="$(env_file_get "$pg_env" POSTGRES_USER || true)"
  pg_db="$(env_file_get "$pg_env" POSTGRES_DB || true)"
  pg_pass="$(env_file_get "$pg_env" POSTGRES_PASSWORD || true)"
  [[ -n "$pg_user" && -n "$pg_db" && -n "$pg_pass" ]] || {
    log_error "postgres.env: POSTGRES_USER, POSTGRES_DB, and POSTGRES_PASSWORD are required"
    errors=$((errors + 1))
  }

  local required_api_keys=(
    DATABASE_URL JWT_SECRET PUBLIC_API_URL CORS_ORIGIN FRONTEND_URL ADMIN_URL
    STORAGE_PROVIDER AWS_STORAGE_BUCKET_NAME AWS_S3_REGION_NAME AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
    GEMINI_API_KEY OPENROUTER_API_KEY OPENROUTER_MODEL
    RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
    INVOICE_SELLER_NAME INVOICE_SELLER_ADDRESS INVOICE_SELLER_GSTIN INVOICE_SELLER_STATE
    SMSLANE_API_KEY SMSLANE_CLIENT_ID SMSLANE_SENDER_ID
    WHATCHIMP_API_TOKEN WHATCHIMP_PHONE_NUMBER_ID WHATCHIMP_TEMPLATE_ID WHATSAPP_VERIFY_TOKEN
    SMTP_HOST SMTP_USER SMTP_PASS SMTP_FROM ADMIN_EMAIL ADMIN_PHONE
  )
  for key in "${required_api_keys[@]}"; do
    val="$(env_file_get "$api_env" "$key" || true)"
    if [[ -z "$val" ]]; then
      log_error "api.env: required variable $key is empty or missing"
      errors=$((errors + 1))
    fi
  done

  local fb_file fb_proj fb_email fb_key
  fb_file="$(env_file_get "$api_env" FIREBASE_SERVICE_ACCOUNT_FILE || true)"
  fb_proj="$(env_file_get "$api_env" FIREBASE_PROJECT_ID || true)"
  fb_email="$(env_file_get "$api_env" FIREBASE_CLIENT_EMAIL || true)"
  fb_key="$(env_file_get "$api_env" FIREBASE_PRIVATE_KEY || true)"
  if [[ -z "$fb_file" && ( -z "$fb_proj" || -z "$fb_email" || -z "$fb_key" ) ]]; then
    log_warn "api.env: Firebase push credentials are incomplete (push notifications will fail with PUSH_NOT_CONFIGURED)"
    warnings=$((warnings + 1))
  fi

  local jwt_secret node_env dep_env allow_dev allowlist cookie_sec rzp_id db_url pub_api cors_val
  jwt_secret="$(env_file_get "$api_env" JWT_SECRET || true)"
  (( ${#jwt_secret} >= 32 )) || {
    log_error "api.env: JWT_SECRET must be at least 32 characters"
    errors=$((errors + 1))
  }
  node_env="$(env_file_get "$api_env" NODE_ENV || true)"
  [[ -z "$node_env" || "$node_env" == "production" ]] || {
    log_error "api.env: NODE_ENV must be production"
    errors=$((errors + 1))
  }
  dep_env="$(env_file_get "$api_env" DEPLOYMENT_ENVIRONMENT || true)"
  [[ -z "$dep_env" ]] || {
    log_error "api.env: DEPLOYMENT_ENVIRONMENT must be unset in production (currently '$dep_env')"
    errors=$((errors + 1))
  }
  allow_dev="$(env_file_get "$api_env" ALLOW_DEV_MASTER_OTP || true)"
  [[ "${allow_dev,,}" != "true" && "$allow_dev" != "1" ]] || {
    log_error "api.env: ALLOW_DEV_MASTER_OTP must not be true in production"
    errors=$((errors + 1))
  }
  allowlist="$(env_file_get "$api_env" MESSAGING_RECIPIENT_ALLOWLIST_ENABLED || true)"
  [[ "${allowlist,,}" != "true" && "$allowlist" != "1" ]] || {
    log_error "api.env: MESSAGING_RECIPIENT_ALLOWLIST_ENABLED must not be true in production"
    errors=$((errors + 1))
  }
  cookie_sec="$(env_file_get "$api_env" AUTH_COOKIE_SECURE || echo true)"
  [[ "${cookie_sec,,}" == "true" || "$cookie_sec" == "1" ]] || {
    log_error "api.env: AUTH_COOKIE_SECURE must be true in production"
    errors=$((errors + 1))
  }
  rzp_id="$(env_file_get "$api_env" RAZORPAY_KEY_ID || true)"
  if [[ "$rzp_id" == rzp_test_* ]]; then
    log_error "api.env: RAZORPAY_KEY_ID is a TEST key (rzp_test_*); production requires live keys (rzp_live_*)"
    errors=$((errors + 1))
  elif [[ "$rzp_id" != rzp_live_* ]]; then
    log_warn "api.env: RAZORPAY_KEY_ID does not start with rzp_live_"
    warnings=$((warnings + 1))
  fi
  db_url="$(env_file_get "$api_env" DATABASE_URL || true)"
  if [[ "$db_url" != *"@prod-postgres:"* ]]; then
    log_error "api.env: DATABASE_URL host must be prod-postgres (preventing accidental connection to testing or local DB)"
    errors=$((errors + 1))
  fi
  pub_api="$(env_file_get "$api_env" PUBLIC_API_URL || true)"
  if [[ "$(url_host "$pub_api")" != "${api_domain,,}" ]]; then
    log_error "api.env: PUBLIC_API_URL host ($(url_host "$pub_api")) does not match build.env PROD_API_DOMAIN ($api_domain)"
    errors=$((errors + 1))
  fi
  cors_val="$(env_file_get "$api_env" CORS_ORIGIN || true)"
  if [[ "$cors_val" != *"https://$prod_domain"* || "$cors_val" != *"https://$admin_domain"* ]]; then
    log_error "api.env: CORS_ORIGIN must include https://$prod_domain and https://$admin_domain"
    errors=$((errors + 1))
  fi

  local fx_key
  fx_key="$(env_file_get "$api_env" EXCHANGE_RATE_API_KEY || true)"
  if [[ -z "$fx_key" ]]; then
    log_warn "api.env: EXCHANGE_RATE_API_KEY is empty (foreign-currency payments will be disabled; INR only)"
    warnings=$((warnings + 1))
  fi

  if (( errors > 0 )); then
    log_error "Production environment validation failed with $errors error(s) and $warnings warning(s)."
    return 1
  fi
  log_ok "Production environment validation passed ($warnings warning(s))"
  return 0
}
