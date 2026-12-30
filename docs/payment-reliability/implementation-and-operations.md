# Payment reliability implementation and operations

## Scope and safety

This branch adds durable Razorpay webhook delivery, captured-payment settlement
checks, opt-in reconciliation, consultation reservation recovery, Admin payment
health visibility, worker heartbeat monitoring, and daily financial summaries.
It does not change refund processing. It does not reschedule appointments,
charge customers, perform historical recovery, or call production services.

No website, mobile, Merchant, or Next.js worktree is part of this change. Existing
public checkout and payment endpoints keep their request and response contracts.
All integration tests use disposable local services and mocked external providers.

## Payment safety invariants

1. A payment can settle only after the gateway reports a captured payment (or a
   signed `payment.captured` / `payment_link.paid` event has no contradictory
   status), and its payment ID, gateway order ID, amount, and currency match.
2. `authorized` is not `captured`. Direct verification rejects authorization
   before the order or paid effects can change.
3. The order row serializes competing settlement attempts. Existing transaction
   idempotency protects invoices, inventory, entitlements, fulfillment, and
   customer success notifications.
4. A verified webhook is persisted before acknowledgement. Duplicate event IDs
   do not repeat paid effects. Worker claims use PostgreSQL `SKIP LOCKED`, a
   lease, exponential retry, a maximum attempt count, and stale-lease recovery.
5. Consultation confirmation locks order, then order items, then the calendar.
   Expiry does not cancel a captured booking. Late capture can reclaim only its
   original requested slot if it is still free; conflicts remain visible for
   staff review.
6. Admin Verify & Sync is read-only against Razorpay until it finds an exact
   captured payment. It does not create or capture a gateway payment. The route
   requires `payments:verify_sync` and records an Admin audit event.
7. External alerts use stable deduplication keys and existing messaging/outbox
   infrastructure. Gateway or messaging calls are not made while database row
   locks are held.
8. Automatic recovery is opt-in. No historical orders are selected by the
   scheduled reconciler.

## Transaction and lock order

For settlement: lock the order row, lock order items in ascending ID order,
then apply fulfillment and entitlement writes, ledger settlement, and invoice
allocation in the same transaction. The consultation recovery path follows
order, order items, then the calendar advisory lock. Reservation-expiry and
slot-claim code takes the calendar lock before it checks/reclaims a slot. No
path holding the calendar lock then requests an order lock.

Razorpay reads occur before settlement locks. Email, WhatsApp, and in-app
delivery use the existing outbox/notification service after the related state
change.

## Database migrations

All changes are additive:

- `20261229160000_payment_reliability_foundation`: durable webhook retry/lease
  columns and indexes, plus worker heartbeat history.
- `20261229170000_daily_payment_reconciliation`: daily financial summary table.
- `20261229180000_payment_verify_sync_permission`: append the narrowly scoped
  verify/sync permission to the existing seeded system Admin role without
  replacing its other permissions. Super Admin remains unrestricted; Support
  does not receive the action.
- `20261230100000_payment_reconciliation_schedule`: persist bounded automatic
  reconciliation attempts and index due orders. A trigger schedules newly
  created Razorpay orders for their first check 10 minutes after creation;
  existing orders remain unscheduled.

The pre-existing webhook rows and payment records are not deleted or rewritten.
Migrations 44–46 were applied successfully to a disposable database already at
the established 43-migration baseline. All 46 migrations also applied
successfully to a second fresh disposable database; both databases reported an
up-to-date migration state.

## Runtime configuration and defaults

| Variable                                | Default  | Effect                                                                                                                                       |
| --------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENT_RECONCILIATION_ENABLED`        | `false`  | Enables automatic captured-payment checks.                                                                                                   |
| `PAYMENT_RECONCILIATION_START_AT`       | unset    | Required UTC ISO-8601 cutoff for automatic checks. Automatic reconciliation fails closed when unset, malformed, or not a real UTC timestamp. |
| `PAYMENT_RECONCILIATION_INTERVAL_MS`    | `120000` | Interval between automatic checks.                                                                                                           |
| `PAYMENT_RECONCILIATION_LOOKBACK_HOURS` | `24`     | Rolling boundary for first checks; due retries and overdue final-schedule rows remain eligible.                                              |
| `PAYMENT_RECONCILIATION_BATCH_SIZE`     | `50`     | Maximum orders checked per run.                                                                                                              |
| `PAYMENT_DAILY_RECONCILIATION_ENABLED`  | `false`  | Enables daily order/ledger totals.                                                                                                           |
| `PAYMENT_ADMIN_ALERTS_ENABLED`          | `false`  | Enables stale-worker Admin alerts.                                                                                                           |
| `PAYMENT_WEBHOOK_WORKER_ENABLED`        | enabled  | Runs durable webhook delivery; this is core webhook handling, not historical payment recovery.                                               |
| `PAYMENT_WEBHOOK_MAX_ATTEMPTS`          | `12`     | Attempts before an inbox event becomes `DEAD`.                                                                                               |
| `PAYMENT_WEBHOOK_POLL_INTERVAL_MS`      | `1000`   | Worker inbox poll interval.                                                                                                                  |

Keep the three automatic switches false until staging observation and owner
approval. The durable webhook worker remains on so acknowledged gateway events
are delivered. Manual Admin Verify & Sync remains available to permitted staff.

`PAYMENT_RECONCILIATION_START_AT` must use a UTC timestamp ending in `Z`, for
example `2026-12-30T12:00:00.000Z`. The scan and its atomic claim always apply
this cutoff. Manual Admin Verify & Sync does not use it.

Each newly created Razorpay order stores at most three automatic status-check
attempts, due at creation +10 minutes, +6 hours, and +24 hours. Every claim
atomically increments the persistent attempt count and moves the next due time
before the Razorpay request, so failed requests count and multiple workers
cannot issue the same scheduled check. Missed schedule points are skipped after
downtime; an overdue order receives at most one request per scheduler run, then
is either due at the next future point or marked complete after the final point.
Successful settlement clears the next due time and marks reconciliation
complete. Signed gateway webhooks and authorized manual Verify & Sync remain
independent of the automatic attempt limit. The rolling lookback applies to
unattempted first checks. Retried orders remain eligible after that window, and
an overdue final-schedule row remains eligible after downtime, while the cutoff
continues to exclude all earlier orders.

For Docker production, keep the selected cutoff in the persistent
`$PROD_ROOT/env/api.env` file. `docker-compose.production.yml` loads that same
file for both `prod-api` and `prod-worker`, so a container restart or image
replacement retains the setting. The tracked `infrastructure/production/env/api.env.example`
keeps reconciliation disabled and the cutoff blank; do not enable automatic
reconciliation until the owner-approved timestamp is written to the persistent
runtime file. Preserve that runtime file during future deployments.

Due orders are read in `(nextCheckAt, createdAt, id)` order. Each successful
claim advances or completes the row even when Razorpay reports no capture, so
unpaid orders do not repeatedly occupy the front of a batch. Persistent due
times and atomic updates provide the same protection across worker restarts.

## Admin Payment Health

`/payment-health` displays worker heartbeat, pending and dead webhook counts,
oldest pending event, stale pending orders, automatic-reconciliation status,
and the latest daily summary. Users with `payments:read` can inspect the page.
Only staff with `payments:verify_sync` can invoke Verify & Sync. The API also
enforces the permission independently of the UI.

## Verification results

- The recorded baseline run had 1,858 unit tests with 2 failures and 709
  integration tests with 28 failures. The failures included the authorized
  payment characterization defect, Windows `C:\\tmp` storage `EPERM`, report
  queue/dispatch issues, and 10 webinar failures.
- Focused candidate tests: 116/116 passed across eight unit and disposable
  database files, including RBAC permissions, webhook retry/dead-letter policy,
  worker concurrency and stale-lease recovery.
- Shared package build, API TypeScript build, and Admin production build passed.
- Repository lint passed with 0 errors and the same 13 existing Admin warnings.
- The first candidate full run without `REDIS_URL` had 31 failures. The three
  Redis lock tests passed when rerun against the disposable Redis container;
  they were test-configuration failures, not code regressions.
- An earlier candidate full-suite attempt with Redis configured completed with
  28 failures in report/fulfillment/webinar and Windows local-storage areas.
  Those results are superseded by the final full-suite run recorded below.
- The full run contained one pre-existing skipped `[PENDING]` astrology fixture;
  the baseline also had that same one skip. No test was newly skipped or
  weakened.
- The repository lockfile contains no Prettier executable/configuration. The
  modified TypeScript and Markdown files were formatted with a one-off Prettier
  3.6.2 invocation; no shared dependency or root config was changed.

Final bounded reconciliation schedule verification on 2026-12-30:

- Full API suite: 2,672 tests across 169 suites, zero failures, zero errors,
  and one existing pending astrology fixture. Merchant database tests ran with
  their required disposable local PostgreSQL configuration; Redis was also
  disposable and local.
- Focused payment, webhook, schedule, and money regression tests: 49 passed.
- Fresh migration rehearsal: all 50 migrations applied. Upgrade rehearsal:
  the existing 49-migration baseline applied, then migration
  `20261230100000_payment_reconciliation_schedule` applied successfully.
- API and package TypeScript, Admin production build, and lint passed. Lint
  retains 13 existing Admin warnings and zero errors.
- Production and complete npm audit each report one moderate `minimatch`
  advisory; no dependency files were changed as part of this schedule update.

## Production compatibility blocker

The production-local booking confirmation email and deployment-script changes
reported during the earlier VPS audit have not been reconciled or verified
against this baseline. Do not prepare or deploy a production candidate until
the preserved VPS backup is reviewed and those fixes are carried forward in a
separate, reviewed deployment candidate. No production host, database,
credentials, customer record, or order was accessed by this implementation.

## Deployment and rollback gates

Before any production rollout, the owner must:

1. Review and reconcile the preserved booking-email and deployment-script fixes.
2. Produce a verified database backup and restore rehearsal.
3. Run `prisma migrate deploy` rehearsal against a production-shaped isolated
   restore and confirm all migrations are complete.
4. Build and stage API, Admin, and worker images from one reviewed source
   revision; verify API/worker schema compatibility and mobile/website contract
   compatibility.
5. Keep reconciliation, daily summaries, and Admin alerts disabled initially;
   keep the webhook queue supervised and inspect dead-letter/backlog metrics.
6. Confirm rollback images and a documented database-compatible rollback plan.

The additive schema can remain after application rollback. Do not roll back by
resetting or deleting production data. No deployment is approved by this
document.
