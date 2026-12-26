# Google Merchant API synchronization

The API uses Merchant API v1 (`merchantapi.googleapis.com/products/v1`) and a PostgreSQL outbox. Product and variant database triggers enqueue changes in the same transaction as catalog, checkout, payment, cancellation, and stock-restoration updates. The queue is independent of report processing. Duplicate changes coalesce by product ID; failed jobs use bounded exponential backoff. Queue processing starts paused until an authorized Admin operator resumes it.

Configuration is deliberately safe by default. Set `GOOGLE_MERCHANT_ENABLED=false` and `GOOGLE_MERCHANT_DRY_RUN=true` until an approved data source and credential file are mounted. Credentials must be mounted as a runtime secret and must not be copied into the image. The client currently accepts an OAuth refresh-token JSON file (`client_id`, `client_secret`, `refresh_token`); service-account credentials are not supported. Tokens and credential content are never returned by API routes.

Only published, available physical products requiring shipping are eligible. The offer ID is the stable product ID. Digital items, services, courses, webinars, reports, and consultations are excluded. Product price uses the database's customer-facing price in paise, the same stored result used by catalog and checkout pricing helpers. No identifier is inferred; optional brand, GTIN, or MPN are read only from explicit product metadata. Shipping policy details need business verification before enabling live submissions.

## Admin API

- `GET /api/v1/admin/google-merchant` reports connection configuration, outbox totals, and cached Google status.
- `GET /api/v1/admin/google-merchant/products` lists physical products and their local queue state.
- `POST /api/v1/admin/google-merchant/products/:id/dry-run` returns the proposed listing without writing to Google.
- `POST /api/v1/admin/google-merchant/products/:id/sync` queues one item.
- `POST /api/v1/admin/google-merchant/sync` requires `{ "confirm": true }` and queues eligible physical items.
- `POST /api/v1/admin/google-merchant/retry-failed` retries failed jobs.
- `PUT /api/v1/admin/google-merchant/pause` accepts `{ "paused": true|false }`.

Google API acceptance is distinct from actual product approval. Approval diagnostics are represented separately and require a status-report importer before they can be populated.

## Production rollout and rollback

Before deployment, compare the running VPS API and worker image source to `e131061`, identify and reconcile the VPS booking-confirmation email fixes, then validate that both API and worker use the same schema and generated Prisma client. The deployment bundle must include only API, Admin, worker, and reviewed migration changes. Preserve the current React/Vite website container, image, routes, and health state; never build or restart the website service and never deploy `apps/website`.

Stage 1: back up the database, deploy backend/admin/worker with Merchant disabled and dry-run enabled, apply the additive migration, and check checkout, payment, booking-email, and worker health. Stage 2: mount credentials securely and verify read-only connectivity. Stage 3: run dry-run eligibility and price audits. Stage 4: obtain explicit approval for the dedicated India data source, then synchronize one approved test product. Stage 5: review Google's processing status and separately approve bulk sync. Stage 6: enable automatic sync.

Service-specific order: (1) build a reviewed API image containing the reconciled production booking-email fixes, deploy the additive Prisma migration once, then roll the API service and verify health plus payment/checkout/booking mail; (2) deploy the worker from the same reviewed source revision and generated Prisma schema/client, keeping `GOOGLE_MERCHANT_ENABLED=false` and `GOOGLE_MERCHANT_DRY_RUN=true`; (3) deploy the Admin image with the Merchant page and established Admin RBAC, then verify Admin login and route access. Do not rebuild, pull, restart, reroute, or replace the React/Vite website service or its image. Capture existing API/worker image IDs and source revision labels before and after each service update.

Rollback: set Merchant disabled and paused, stop the worker, then redeploy the prior API/admin/worker image after confirming compatibility. The migration is additive; leave queue rows and tables in place during rollback. Do not run destructive down migrations. Keep the live website service untouched.

## Read-only VPS audit

`scripts/audit-production-merchant-baseline.sh` is a read-only pre-deployment comparison. It reports the checked-out production source and booking/email path changes, API/Admin/worker/website container and image IDs/revisions, API/worker image identity, and Prisma migration status from the API container. It does not print container environment variables, credentials, or database connection strings. It has not been run against any production endpoint. A local smoke check used the detached baseline worktree and an unavailable local Docker daemon to verify the unpushed-branch fallback. It resolves the production Compose services (`prod-api`, `prod-admin`, `prod-worker`, `prod-website`) by Docker labels; set `COMPOSE_PROJECT` if multiple Compose projects are running. `MERCHANT_REF` is optional in practice: if the branch is absent on the VPS, the script continues using `e131061` as the source comparison ref and reports the Merchant migration/ref as unavailable. No fetch or file copy is needed.

After a separate approval to audit the VPS, stream the local script to Bash over SSH so the unpushed branch and script do not need to be installed on the VPS:

```bash
VPS_SSH_TARGET='user@host'
COMPOSE_PROJECT='actual-compose-project'
ssh "$VPS_SSH_TARGET" \
  'ALLOW_PRODUCTION_READ_ONLY_AUDIT=I_UNDERSTAND PROD_REPO_PATH=/srv/astro-sushil BASELINE_REF=e131061 COMPOSE_PROJECT=actual-compose-project bash -s' \
  < scripts/audit-production-merchant-baseline.sh
```

For a manual review, run these read-only commands on the VPS:

```bash
git -C /srv/astro-sushil rev-parse HEAD
git -C /srv/astro-sushil status --short
git -C /srv/astro-sushil diff --name-status e131061 HEAD -- apps/api/src/modules/bookings apps/api/src/services/email.service.ts apps/api/src/services/messaging apps/api/src/modules/notifications
git -C /srv/astro-sushil status --short -- apps/api/src/modules/bookings apps/api/src/services/email.service.ts apps/api/src/services/messaging apps/api/src/modules/notifications
git -C /srv/astro-sushil diff e131061 HEAD -- apps/api/src/modules/bookings apps/api/src/services/email.service.ts apps/api/src/services/messaging apps/api/src/modules/notifications
COMPOSE_PROJECT='actual-compose-project'
for service in prod-api prod-admin prod-worker prod-website; do docker ps --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" --filter "label=com.docker.compose.service=$service" --format "service=$service container={{.ID}} image={{.Image}} status={{.Status}}"; done
for service in prod-api prod-admin prod-worker prod-website; do id="$(docker ps --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" --filter "label=com.docker.compose.service=$service" --format '{{.ID}}' | head -n 1)"; if [ -n "$id" ]; then docker inspect --format '{{.Name}} state={{.State.Status}} container_id={{.Id}} configured_image={{.Config.Image}} image_id={{.Image}} source_revision={{index .Config.Labels "org.opencontainers.image.revision"}}' "$id"; fi; done
api_id="$(docker ps --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" --filter 'label=com.docker.compose.service=prod-api' --format '{{.ID}}' | head -n 1)"; if [ -n "$api_id" ]; then docker exec -w /app/apps/api "$api_id" ./node_modules/.bin/prisma migrate status --schema prisma/schema.prisma; fi
```

The feature branch starts at `e131061`, so the audit cannot certify booking confirmation fixes until the production source/image and the booking/email changes are reviewed and reconciled in a deployment candidate. API and worker images must be inspected independently. Do not deploy if their revisions or Prisma clients are incompatible, if migration status is unknown, or if production booking/email edits are absent from the candidate.
