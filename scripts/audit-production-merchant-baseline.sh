#!/usr/bin/env bash
# Read-only production baseline audit. This script must never be used to deploy.
set -euo pipefail

if [[ "${ALLOW_PRODUCTION_READ_ONLY_AUDIT:-}" != "I_UNDERSTAND" ]]; then
  echo "Refusing to inspect production without explicit ALLOW_PRODUCTION_READ_ONLY_AUDIT=I_UNDERSTAND" >&2
  exit 2
fi

PROD_REPO_PATH="${PROD_REPO_PATH:-/srv/astro-sushil}"
MERCHANT_REF="${MERCHANT_REF:-feature/google-merchant-sync}"
BASELINE_REF="${BASELINE_REF:-e131061}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-}"
API_SERVICE="${API_SERVICE:-prod-api}"
ADMIN_SERVICE="${ADMIN_SERVICE:-prod-admin}"
WORKER_SERVICE="${WORKER_SERVICE:-prod-worker}"
WEBSITE_SERVICE="${WEBSITE_SERVICE:-prod-website}"
API_CONTAINER="${API_CONTAINER:-}"
ADMIN_CONTAINER="${ADMIN_CONTAINER:-}"
WORKER_CONTAINER="${WORKER_CONTAINER:-}"
WEBSITE_CONTAINER="${WEBSITE_CONTAINER:-}"
PRISMA_WORKDIR="${PRISMA_WORKDIR:-/app/apps/api}"
PRISMA_SCHEMA="${PRISMA_SCHEMA:-prisma/schema.prisma}"

if ! git -C "$PROD_REPO_PATH" rev-parse --git-dir >/dev/null 2>&1; then
  echo "Production source repository is unavailable: $PROD_REPO_PATH" >&2
  exit 3
fi
COMPARE_REF=""
if git -C "$PROD_REPO_PATH" rev-parse --verify "$MERCHANT_REF^{commit}" >/dev/null 2>&1; then
  COMPARE_REF="$MERCHANT_REF"
  echo "Merchant ref is available locally; comparing source paths to it."
elif git -C "$PROD_REPO_PATH" rev-parse --verify "$BASELINE_REF^{commit}" >/dev/null 2>&1; then
  COMPARE_REF="$BASELINE_REF"
  echo "Merchant ref is not present on the VPS; continuing without fetch and comparing production changes to $BASELINE_REF."
else
  echo "Neither Merchant ref nor baseline ref is present; production source/image/migration audit will continue, booking-file comparison is deferred."
fi

echo "== Production source =="
git -C "$PROD_REPO_PATH" rev-parse HEAD
git -C "$PROD_REPO_PATH" status --short
if [[ -n "$COMPARE_REF" ]]; then
  echo "Source comparison ref: $(git -C "$PROD_REPO_PATH" rev-parse "$COMPARE_REF^{commit}")"
  echo "Booking/email source paths changed between source and comparison ref:"
  git -C "$PROD_REPO_PATH" diff --name-status "$COMPARE_REF" HEAD -- \
    apps/api/src/modules/bookings \
    apps/api/src/services/email.service.ts \
    apps/api/src/services/messaging \
    apps/api/src/modules/notifications
else
  echo "No source comparison ref is available; review booking/email source manually."
fi
echo "Local uncommitted booking/email paths:"
git -C "$PROD_REPO_PATH" status --short -- \
  apps/api/src/modules/bookings \
  apps/api/src/services/email.service.ts \
  apps/api/src/services/messaging \
  apps/api/src/modules/notifications

inspect_container() {
  local name="$1"
  local service="$2"
  if [[ -z "$name" ]]; then
    echo "$service: no container target found"
    return 0
  fi
  if ! docker inspect "$name" >/dev/null 2>&1; then
    echo "$name: not found" >&2
    return 0
  fi
  docker inspect --format '{{.Name}} state={{.State.Status}} container_id={{.Id}} configured_image={{.Config.Image}} image_id={{.Image}} source_revision={{index .Config.Labels "org.opencontainers.image.revision"}}' "$name"
}

resolve_container() {
  local explicit="$1"
  local service="$2"
  if [[ -n "$explicit" ]]; then
    printf '%s' "$explicit"
    return 0
  fi
    local filters=(--filter "label=com.docker.compose.service=$service")
    if [[ -n "$COMPOSE_PROJECT" ]]; then
      filters+=(--filter "label=com.docker.compose.project=$COMPOSE_PROJECT")
    fi
    local matches
    matches="$(docker ps "${filters[@]}" --format '{{.ID}}')"
    if [[ -n "$matches" && "$matches" != *$'\n'* ]]; then
      printf '%s' "$matches"
    elif [[ -n "$matches" ]]; then
      echo "$service: multiple running containers match; set its *_CONTAINER explicitly" >&2
    fi
}

echo "== Running API, Admin, worker and website containers/images (no environment values are read) =="
API_CONTAINER="$(resolve_container "$API_CONTAINER" "$API_SERVICE")"
ADMIN_CONTAINER="$(resolve_container "$ADMIN_CONTAINER" "$ADMIN_SERVICE")"
WORKER_CONTAINER="$(resolve_container "$WORKER_CONTAINER" "$WORKER_SERVICE")"
WEBSITE_CONTAINER="$(resolve_container "$WEBSITE_CONTAINER" "$WEBSITE_SERVICE")"
API_IMAGE_LINE="$(inspect_container "$API_CONTAINER" "$API_SERVICE")"
ADMIN_IMAGE_LINE="$(inspect_container "$ADMIN_CONTAINER" "$ADMIN_SERVICE")"
WORKER_IMAGE_LINE="$(inspect_container "$WORKER_CONTAINER" "$WORKER_SERVICE")"
WEBSITE_IMAGE_LINE="$(inspect_container "$WEBSITE_CONTAINER" "$WEBSITE_SERVICE")"
printf '%s\n%s\n%s\n%s\n' "$API_IMAGE_LINE" "$ADMIN_IMAGE_LINE" "$WORKER_IMAGE_LINE" "$WEBSITE_IMAGE_LINE"
if [[ -n "$API_CONTAINER" && -n "$WORKER_CONTAINER" ]] && docker inspect "$API_CONTAINER" >/dev/null 2>&1 && docker inspect "$WORKER_CONTAINER" >/dev/null 2>&1; then
  API_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$API_CONTAINER")"
  WORKER_IMAGE_ID="$(docker inspect --format '{{.Image}}' "$WORKER_CONTAINER")"
  if [[ "$API_IMAGE_ID" == "$WORKER_IMAGE_ID" ]]; then
    echo "API and worker use the same immutable image ID."
  else
    echo "API and worker use different image IDs; verify their source revisions and schema/client compatibility."
  fi
fi

echo "== Prisma migration state (read-only Prisma migrate status) =="
if [[ -n "$API_CONTAINER" ]]; then
  docker exec -w "$PRISMA_WORKDIR" "$API_CONTAINER" ./node_modules/.bin/prisma migrate status --schema "$PRISMA_SCHEMA"
else
  echo "Prisma migration status unavailable because the API container could not be resolved."
fi

if git -C "$PROD_REPO_PATH" rev-parse --verify "$MERCHANT_REF^{commit}" >/dev/null 2>&1; then
  echo "== Merchant migration in comparison source =="
  git -C "$PROD_REPO_PATH" ls-tree -r --name-only "$MERCHANT_REF" -- apps/api/prisma/migrations | \
    awk '/apps\/api\/prisma\/migrations\/[^/]+\/migration.sql$/ { print }'
else
  echo "Merchant migration file is not present in the VPS repository because the feature ref is unavailable."
fi
echo "Audit complete; review booking/email differences and service-specific compatibility before proposing deployment."
