# Astro Sushil Production Rollback Procedure

This guide covers reverting safely to the legacy production stack (`astrosushil-staging-backend` + MongoDB Atlas) if a critical issue occurs during or shortly after cutover.

---

## 1. Rollback Safety Invariants (Preserved by Design)

1. **MongoDB Atlas (`cluster0.2xs6or9.mongodb.net`) is NEVER modified or deleted** during export or import.
2. **Existing AWS S3 object ACLs are NOT modified automatically** during cutover, so legacy public S3 URLs remain functional if traffic returns to the old backend.
3. **Docker Caddy TLS volumes (`astrosushil-caddy-data`, `astrosushil-caddy-config`), PostgreSQL (`prod_pgdata`), and MongoDB backups (`/opt/astro-sushil/production/backups/`) are NEVER deleted** by `--rollback`.
4. **Frozen legacy containers** recorded during the maintenance freeze remain stopped (not deleted) for fast restart.

---

## 2. Automated Rollback Command

```bash
sudo ./scripts/deploy-production.sh --rollback
```

After typing `ROLLBACK ASTRO PRODUCTION`, `--rollback`:
1. Validates the pre-cutover backup `/opt/astrosushil/production/rollback/Caddyfile.pre-prod` inside `astrosushil-staging-caddy`.
2. Restores it to the actual mounted Caddyfile path (e.g. `/opt/astrosushil/staging/Caddyfile`).
3. Reloads `astrosushil-staging-caddy` gracefully (`caddy reload`), keeping `astrosushil-caddy-data`, `astro-testing` sites, and unrelated sites intact.
4. Stops `astro_production` containers (`docker compose stop`, preserving all named volumes).
5. Prompts to restart every legacy container listed in `/opt/astro-sushil/production/rollback/frozen-legacy-containers.list` (e.g. `astrosushil-staging-backend` and any other frozen worker/backend containers).

---

## 3. Post-Rollback Verification & Reconciliation

1. Verify `docker ps` shows `astrosushil-staging-caddy` and the intended legacy container(s) running.
2. Verify HTTPS traffic on `https://astrosushil.com` and `https://admin.astrosushil.com`.
3. Verify Razorpay Live webhook points to the active legacy backend URL if changed.
4. **If real orders/payments occurred on PostgreSQL during the live window before rollback:** `prod_pgdata` remains intact while `astro_production` is stopped. Export rows created after `COMPLETED_AT` in `/opt/astro-sushil/production/data/migration-state.env` and reconcile against Razorpay before abandoning the cutover.
5. **Reverting an application update within the PostgreSQL stack:** Prisma migrations are forward-only; restore a pre-update dump via `./scripts/backup-postgres.sh --restore /opt/astro-sushil/production/backups/postgres/<pre-update>.dump` and redeploy the previous `PROD_IMAGE_TAG`.
