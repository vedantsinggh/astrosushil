# Astro Sushil Production Deployment Runbook

This document covers deploying the updated Astro Sushil monorepo (`apps/website`, `apps/admin`, `apps/api`, `apps/api/dist/worker.js`, PostgreSQL, Redis) onto the production VPS using Docker Compose (`docker-compose.production.yml`), while integrating safely with your existing Docker Caddy container (`astrosushil-staging-caddy`), preserving `astrosushil-caddy-data` / `astrosushil-caddy-config`, and isolating the `astro_testing` stack.

---

## 1. Architecture & Isolation Overview

| Component | Service / Container | Bind / Network | Persistent Volume / Storage |
|---|---|---|---|
| Website (React 19 + Vite) | `prod-website` | `127.0.0.1:28080` (`prod_edge`) | Stateless nginx image |
| Admin (Next.js 16) | `prod-admin` | `127.0.0.1:28081` (`prod_edge`) | Stateless Next.js image |
| API Server (Fastify 5) | `prod-api` | `127.0.0.1:28082` (`prod_backend`, `prod_edge`) | AWS S3 (existing bucket) |
| Background Worker | `prod-worker` | No ports (`prod_backend`, `prod_edge`) | AWS S3 + local XeLaTeX/poppler |
| PostgreSQL (16/18) | `prod-postgres` | Internal only (`prod_backend`) | Named volume `prod_pgdata` |
| Redis 7 | `prod-redis` | Internal only (`prod_backend`) | Named volume `prod_redisdata` |
| Docker Reverse Proxy | Existing `astrosushil-staging-caddy` | Public `80`, `443` | `/opt/astrosushil/staging/Caddyfile` + volumes `astrosushil-caddy-data`, `astrosushil-caddy-config` |

- **Docker Caddy Networking:** `scripts/deploy-production.sh` inspects `astrosushil-staging-caddy`. When running in Docker bridge mode, it attaches `astrosushil-staging-caddy` to `astro_production_prod_edge` (`docker network connect`) and configures Caddy to proxy directly to `prod-website:80`, `prod-admin:3000`, and `prod-api:3000` (if `NetworkMode == "host"`, it targets `127.0.0.1:28080–28082`).
- **Isolation from Testing Stack:** Testing uses `astro_testing`, subnet `172.30.118.0/24`, loopback ports `18080–18082`, and `testing_pgdata`. Production uses `astro_production`, subnet `172.30.119.0/24`, loopback ports `28080–28082`, and `prod_pgdata`. Unrelated site blocks and `astro-testing` blocks in `/opt/astrosushil/staging/Caddyfile` are preserved verbatim.

---

## 2. Exact DNS Records, Ports & Firewall Rules

### Required DNS Records
- `A` (and `AAAA` if IPv6 enabled): `astrosushil.com` → `<VPS_PUBLIC_IP>`
- `A` (or `CNAME`): `www.astrosushil.com` → `<VPS_PUBLIC_IP>`
- `A`: `admin.astrosushil.com` → `<VPS_PUBLIC_IP>`
- `A`: **`api.astrosushil.com`** OR **`backend.astrosushil.com`** → `<VPS_PUBLIC_IP>` *(match `PROD_API_DOMAIN`)*

> **Domain Note:** `apps/website/Dockerfile` defaults `VITE_API_URL` to `https://backend.astrosushil.com/api/v1`, whereas `apps/website/src/config/api.js` and `apps/website/index.html` fall back to `https://api.astrosushil.com/api/v1`. Set `PROD_API_DOMAIN`, `PROD_WEBSITE_API_URL`, `PROD_ADMIN_API_URL`, and `PUBLIC_API_URL` explicitly to whichever API subdomain your DNS & mobile app use.

### Required Ports & Firewall Rules
- **Inbound Public:** `TCP 80` (HTTP/ACME), `TCP 443` (HTTPS), `TCP 22` (SSH).
- **Never Expose Publicly:** `28080–28082` (loopback only), `5432` (PostgreSQL, `prod_backend` only), `6379` (Redis, `prod_backend` only).

---

## 3. Initial VPS Setup (Environment Files)

```bash
sudo install -d -m 700 /opt/astro-sushil/production \
  /opt/astro-sushil/production/env \
  /opt/astro-sushil/production/data \
  /opt/astro-sushil/production/backups/postgres \
  /opt/astro-sushil/production/backups/mongo \
  /opt/astro-sushil/production/logs \
  /opt/astro-sushil/production/caddy \
  /opt/astro-sushil/production/rollback

sudo cp infrastructure/production/env/build.env.example /opt/astro-sushil/production/env/build.env
sudo cp infrastructure/production/env/postgres.env.example /opt/astro-sushil/production/env/postgres.env
sudo cp infrastructure/production/env/api.env.example /opt/astro-sushil/production/env/api.env
sudo chmod 600 /opt/astro-sushil/production/env/*.env
```

Fill every `__SET_ME__` placeholder in those three files (see [PRODUCTION_ENV_CHECKLIST.md](./PRODUCTION_ENV_CHECKLIST.md)).

---

## 4. Staged First-Launch Procedure

Before Stage 1, you may optionally inspect host readiness read-only:
```bash
sudo ./scripts/deploy-production.sh --preflight
sudo ./scripts/deploy-production.sh --dry-run
```

### Stage 1: Safe Production Preparation (`--prepare`)
```bash
sudo ./scripts/deploy-production.sh --prepare
```
- Runs production preflight (with `--skip-writer-inspect`) and environment validation (`build.env`, `postgres.env`, `api.env`).
- Builds `prod-api`, `prod-admin`, and `prod-website` images (unless `--skip-build`).
- Starts **only** `prod-postgres` and `prod-redis`, waits for both health checks, runs `prisma migrate deploy` via `prod-migrate`, and verifies PostgreSQL connectivity, schema state, and Redis `PING`.
- Does **not** start `prod-api`, `prod-worker`, `prod-admin`, or `prod-website`.
- Does **not** attach `astrosushil-staging-caddy` to `prod_edge` or touch `/opt/astrosushil/staging/Caddyfile`.
- Does **not** inspect, freeze, or stop legacy MongoDB writers, and does **not** run MongoDB migration.

### Stage 2: Privately Verify PostgreSQL and Redis
```bash
sudo PROD_ROOT=/opt/astro-sushil/production docker compose --project-name astro_production \
  --env-file /opt/astro-sushil/production/env/build.env -f docker-compose.production.yml ps
sudo PROD_ROOT=/opt/astro-sushil/production docker compose --project-name astro_production \
  --env-file /opt/astro-sushil/production/env/build.env -f docker-compose.production.yml \
  exec -T prod-redis redis-cli ping
```
- Confirm `prod-postgres` and `prod-redis` are `healthy` and no application containers or Caddy routes changed.
- *(Optional pre-freeze dry run)* Take a read-only MongoDB dry-run check before stopping writers:
  ```bash
  sudo ./scripts/migrate-production-from-mongo.sh --dry-run
  ```

### Stage 3: Backups and Guarded MongoDB Migration
```bash
sudo ./scripts/migrate-production-from-mongo.sh
# OR:
sudo ./scripts/deploy-production.sh --migrate-only --skip-build
```
- Inspects all running containers via `scripts/lib/vps_inspect.py` (checking `.Config.Env`, mounted env files such as `/var/env/astrosushil-staging/backend.env -> /app/.env`, in-container `.env*`, and active `node src/server.js` / worker processes across `astrosushil-category-final`, `astrosushil-staging-backend`, `astrosushil-staging-backend-before-update`, and `astrosushil-staging-backend-before-invoice-0a9d5e7`).
- After explicit confirmation (`FREEZE LEGACY MONGO WRITERS`), records each container **before** stopping it into `/opt/astro-sushil/production/rollback/frozen-legacy-containers.list`, stops every writer, and verifies zero active writers remain both post-freeze and immediately before the final MongoDB dump.
- Takes a verified PostgreSQL pre-migration backup via `scripts/backup-postgres.sh --label pre-migration --keep 0` (verified with `pg_restore --list` and `sha256sum -c`; never deletes older backups unless `--keep N` is explicitly requested).
- Exports MongoDB read-only, runs dry-run & confirmed import (`MIGRATE PRODUCTION FROM MONGO`), runs reconciliation, report key backfill, and `verify-database.sql`, and marks `MIGRATION_STATUS=COMPLETED` **only** if every gate passes.

### Stage 4 & Stage 5: Start Application Services, Verify Health, and Confirmed Caddy Cutover
```bash
sudo ./scripts/deploy-production.sh --deploy --skip-build
```
- **Stage 4 (Application Startup & Loopback Verification):** Starts `prod-api`, `prod-worker`, `prod-website`, and `prod-admin`, waits for health checks, and verifies loopback endpoints (`/health`, `/ready`, website `127.0.0.1:28080`, admin `127.0.0.1:28081`) while public Caddy routing is still untouched.
- **Stage 5 (Explicitly Confirmed Caddy Cutover):** Connects `astrosushil-staging-caddy` to `astro_production_prod_edge` (in bridge mode), renders and validates the candidate `/opt/astrosushil/staging/Caddyfile` inside `astrosushil-staging-caddy`, prompts explicitly before backing up to `/opt/astro-sushil/production/rollback/Caddyfile.pre-prod` and applying the block update, and reloads Caddy gracefully.
- *(Post-Cutover Human Checklist)*
  - Initialize `INV-AS/<n>` invoice counter in Admin → Invoices.
  - Verify Razorpay Live webhook URL (`https://<PROD_API_DOMAIN>/api/v1/webhooks/razorpay`).
  - Verify OTP login, Admin login, Free Kundli, Match-Making, historical report presigned download, and digital product presigned download.
  - *(Optional)* Rebuild `prod-website` once after API DNS is live so `vite-plugin-sitemap` populates dynamic blog/product/report routes into `sitemap.xml`:
    ```bash
    sudo PROD_ROOT=/opt/astro-sushil/production docker compose --project-name astro_production \
      --env-file /opt/astro-sushil/production/env/build.env -f docker-compose.production.yml \
      up -d --build prod-website
    ```

---

## 5. Subsequent Application Updates (Normal Deploys)

Once `/opt/astro-sushil/production/data/migration-state.env` records `MIGRATION_STATUS=COMPLETED`, normal updates automatically skip MongoDB import:

```bash
git pull origin <release-branch>
sudo ./scripts/backup-postgres.sh --label pre-update
sudo ./scripts/deploy-production.sh --deploy
```

- **Never** run `docker compose down -v`.

---

## 6. Backups, Log Rotation & VPS Cleanup Audit

- **Nightly PostgreSQL Backup Cron (`/etc/cron.d/astro-prod-backup`):**
  ```cron
  30 3 * * * root /path/to/repo/scripts/backup-postgres.sh --label nightly --keep 14 >/var/log/astro-prod-backup.log 2>&1
  ```
- **Container Log Rotation:** `json-file` with `max-size: 20m`, `max-file: 5` (max 100 MB per container).
- **VPS Cleanup Audit (Read-Only):**
  ```bash
  sudo ./scripts/production-cleanup-audit.sh
  ```
  Generates a full classification report (`Required by current production`, `Required for rollback`, `Testing-only`, `Confirmed unused`, `Unknown; manual review required`) and an explicit-confirmation cleanup helper that never deletes `astrosushil-caddy-data`, `astrosushil-caddy-config`, MongoDB backups, PostgreSQL volumes, or rollback containers.
