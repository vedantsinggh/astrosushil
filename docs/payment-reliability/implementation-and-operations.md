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

The pre-existing webhook rows and payment records are not deleted or rewritten.
Migrations 44–46 were applied successfully to a disposable database already at
the established 43-migration baseline. All 46 migrations also applied
successfully to a second fresh disposable database; both databases reported an
up-to-date migration state.

## Runtime configuration and defaults

| Variable | Default | Effect |
| --- | --- | --- |
| `PAYMENT_RECONCILIATION_ENABLED` | `false` | Enables automatic captured-payment checks. |
| `PAYMENT_RECONCILIATION_INTERVAL_MS` | `120000` | Interval between automatic checks. |
| `PAYMENT_RECONCILIATION_LOOKBACK_HOURS` | `24` | Maximum age considered by the automatic scan. |
| `PAYMENT_RECONCILIATION_BATCH_SIZE` | `50` | Maximum orders checked per run. |
| `PAYMENT_DAILY_RECONCILIATION_ENABLED` | `false` | Enables daily order/ledger totals. |
| `PAYMENT_ADMIN_ALERTS_ENABLED` | `false` | Enables stale-worker Admin alerts. |
| `PAYMENT_WEBHOOK_WORKER_ENABLED` | enabled | Runs durable webhook delivery; this is core webhook handling, not historical payment recovery. |
| `PAYMENT_WEBHOOK_MAX_ATTEMPTS` | `12` | Attempts before an inbox event becomes `DEAD`. |
| `PAYMENT_WEBHOOK_POLL_INTERVAL_MS` | `1000` | Worker inbox poll interval. |

Keep the three automatic switches false until staging observation and owner
approval. The durable webhook worker remains on so acknowledged gateway events
are delivered. Manual Admin Verify & Sync remains available to permitted staff.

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
- With the Redis URL configured, the full candidate suite completed with 28
  failures. They are in the already failing report/fulfillment/webinar and
  Windows local-storage areas. The prior authorized-payment failure now passes.
  The previous consultation-confirmation baseline failure also passed. No new
  payment webhook, reconciliation, or Admin permission test failure was found.
- The full run contained one pre-existing skipped `[PENDING]` astrology fixture;
  the baseline also had that same one skip. No test was newly skipped or
  weakened.
- The Windows `C:\\tmp` storage tests still need a supported test path or a
  Windows environment with permission to create those directories; assertions
  were not changed.
- The repository lockfile contains no Prettier executable/configuration. An
  attempt to resolve it with `npx` was blocked by network access, so no shared
  dependency or root config was changed. Modified source remains manually
  formatted and passes TypeScript/lint/build checks.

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
