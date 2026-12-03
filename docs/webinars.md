# Webinar Management Module Architecture

The Astro Sushil Webinar Management Module provides live webinar discovery, series organization, paid Razorpay checkout, protected Zoom join links, private/external recording delivery, and scheduled notifications across the Fastify API (`apps/api`), Next.js Admin Portal (`apps/admin`), React Website (`apps/website`), and Flutter Mobile App (`apps/mobile`).

---

## 1. Database Models (`apps/api/prisma/schema.prisma`)

- **`Webinar` (`webinars`)**: Stores title, unique `slug`, descriptions, `bannerImageUrl`/`bannerImageKey`, speaker details, `scheduledStartAt` (UTC), `durationMinutes` (`> 0`), `timezone` (IANA), `zoomMeetingUrl`, `accessType` (`FREE` | `PAID`), `pricePaise` (integer minor units `>= 0`), `currency`, `salesDeadlineAt`, `publicationStatus` (`DRAFT` | `PUBLISHED` | `ARCHIVED`), `lifecycleStatus` (`SCHEDULED` | `LIVE` | `COMPLETED` | `CANCELLED`), and `createdById`.
- **`WebinarSeries` (`webinar_series`)** & **`WebinarSeriesSession` (`webinar_series_sessions`)**: Ordered multi-session series with `@@unique([seriesId, webinarId])`, `@@unique([seriesId, sessionOrder])`, and `CHECK ("sessionOrder" >= 1)`. Series access is evaluated per individual session.
- **`WebinarEntitlement` (`webinar_entitlements`)**: Tracks paid access (`source: PURCHASE`, `status: ACTIVE | EXPIRED | REVOKED`, `orderId`, `paymentTransactionId`). Partial unique index `webinar_entitlements_active_user_webinar_key` prevents duplicate `ACTIVE` entitlements for `(userId, webinarId)` while preserving revoked audit rows.
- **`WebinarRecording` (`webinar_recordings`)**: Stores `recordingUrl` (external HTTPS from approved hosts) or private `storageKey`, `recordingType` (`MP4`, `HLS`, `YOUTUBE`, `ZOOM_CLOUD`, `STORAGE_FILE`), and `visibility` (`PUBLIC`, `ENTITLED_ONLY`, `PRIVATE`).
- **`WebinarNotificationJob` (`webinar_notification_jobs`)**: Durable scheduled jobs (`ANNOUNCEMENT`, `PURCHASE_CONFIRMATION`, `REMINDER_24H`, `REMINDER_15M`, `RESCHEDULED`, `CANCELLED`, `RECORDING_AVAILABLE`) with unique `idempotencyKey`.

**Migrations:**
1. `20261203091756_add_webinars_foundation`
2. `20261203093551_add_webinar_order_item_type`
3. `20261203101735_add_webinar_notification_jobs`

---

## 2. API Endpoints (`/api/v1`)

### Public Discovery (Zoom URLs never exposed)
- `GET /webinars` — Paginated, sortable, filterable (`status=upcoming|ongoing|completed`, `accessType=FREE|PAID`, `seriesId`, `search`).
- `GET /webinars/:id` — Lookup by UUID or slug (`PUBLISHED` only).
- `GET /webinar-series` & `GET /webinar-series/:id` — Published series and ordered published sessions.

### Authenticated User & Protected Access
- `GET /users/me/webinars` & `GET /users/me/webinars/:id` — Returns accessible webinars, `access` decision, `joinAvailability`, and recording metadata.
- `POST /webinars/:id/purchase` — Initiates Razorpay checkout using server-authoritative `pricePaise`.
- `GET /webinars/:id/join` — Verifies authentication, access policy, and joining window before returning `zoomMeetingUrl`.
- `GET /webinars/:id/recording` — Verifies authentication, access policy, recording ownership, and visibility; issues 300s signed URLs for `storageKey`-backed recordings.

### Admin Portal (`/api/v1/admin/*`, `checkPermission('webinars:*')` + `adminService.logAction`)
- `GET /admin/webinars`, `GET /admin/webinars/:id`, `POST /admin/webinars`, `PATCH /admin/webinars/:id`, `DELETE /admin/webinars/:id`
- `POST /admin/webinars/:id/publish`, `POST /admin/webinars/:id/unpublish`, `POST /admin/webinars/:id/cancel`
- `GET /admin/webinars/stats`, `GET /admin/webinars/analytics`, `GET /admin/webinars/purchases`
- `GET /admin/webinars/recordings`, `POST /admin/webinars/:id/recordings`, `PATCH /admin/webinars/recordings/:recordingId`, `DELETE /admin/webinars/recordings/:recordingId`
- `GET /admin/webinar-series`, `POST /admin/webinar-series`, `PATCH /admin/webinar-series/:id`, `DELETE /admin/webinar-series/:id`, `POST /admin/webinar-series/:id/publish`, `POST /admin/webinar-series/:id/unpublish`, `POST /admin/webinar-series/:id/sessions`, `DELETE /admin/webinar-series/:id/sessions/:sessionId`, `PUT /admin/webinar-series/:id/sessions/reorder`

---

## 3. Payment, Entitlement & Zoom Policies

- **Free Webinars:** Authenticated users access published, non-cancelled free webinars via `evaluateWebinarAccess` (`FREE_ACCESS`) without registration or purchase records.
- **Paid Webinars:** `POST /webinars/:id/purchase` creates `Order` + `OrderItem(WEBINAR)` + `PaymentTransaction(PENDING)` + Razorpay order. Entitlements are granted atomically inside `prisma.$transaction` on `POST /payments/verify` or `POST /webhooks/razorpay` (`payment.captured`), and revoked on full refund (`commerceService.requestRefund` / `refund.processed`).
- **Joining Window Policy:** `SCHEDULED` webinars are joinable from `WEBINAR_JOIN_OPEN_BEFORE_MINUTES` (default `30`) before `scheduledStartAt` until `WEBINAR_JOIN_CLOSE_AFTER_MINUTES` (default `30`) after `scheduledStartAt + durationMinutes`. `LIVE` webinars are joinable until marked `COMPLETED` or `CANCELLED`.
- **URL Security & Log Redaction:** Only `https://` Zoom URLs (`zoom.us`, `*.zoom.us`, `zoom.gov`, `*.zoom.gov`) and approved HTTPS recording hosts are accepted. `zoomMeetingUrl`, `recordingUrl`, and `signedUrl` are redacted in `LOG_REDACT_KEYS`.

---

## 4. Notifications & Worker Sweeps

- `MessagingScheduler` (`apps/api/src/worker.ts`) runs the webinar notification sweep every 60 seconds (disable with `WEBINAR_REMINDER_SCHEDULER_ENABLED=false`).
- Reminders (`24h` and `15m` before start) are scheduled on publish, cancelled and re-scheduled on reschedule, and cancelled on webinar cancellation.
- Paid webinar reminders/recordings dynamically target users with `ACTIVE` `WebinarEntitlement` records and respect `NotificationPreference`.

---

## 5. Environment Variables & Testing

- `WEBINAR_JOIN_OPEN_BEFORE_MINUTES` (default `30`)
- `WEBINAR_JOIN_CLOSE_AFTER_MINUTES` (default `30`)
- `WEBINAR_REMINDER_SCHEDULER_ENABLED` (default enabled; `"false"` to disable)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

**Run migrations (non-production):**
```bash
cd apps/api && npx prisma migrate deploy
```

**Run tests:**
```bash
cd apps/api && npx vitest run --fileParallelism=false \
  tests/unit/webinars-policy.test.ts \
  tests/integration/webinars.test.ts \
  tests/integration/webinars-payments.test.ts \
  tests/integration/webinars-admin-ops.test.ts \
  tests/integration/webinars-security-zoom-recording.test.ts \
  tests/integration/webinars-notifications.test.ts
```
