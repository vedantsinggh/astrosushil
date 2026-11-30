# Astro Sushil Production Environment Variable Checklist

> **Security Rule:** Never commit real secrets to Git. Never expose secrets in terminal logs or chat. Keep production env files under `/opt/astro-sushil/production/env/` with `chmod 600` inside a `chmod 700` directory.

The production Compose stack ([docker-compose.production.yml](./docker-compose.production.yml)) splits configuration across three files so database and API secrets never leak into frontend builds:
1. `/opt/astro-sushil/production/env/build.env` — build args, domains, loopback ports, container limits ([build.env.example](./infrastructure/production/env/build.env.example))
2. `/opt/astro-sushil/production/env/postgres.env` — PostgreSQL initialization credentials ([postgres.env.example](./infrastructure/production/env/postgres.env.example))
3. `/opt/astro-sushil/production/env/api.env` — API + Worker runtime secrets ([api.env.example](./infrastructure/production/env/api.env.example))

---

## 1. Build, Domains & Host Proxy (`build.env`)

| Variable | Mandatory | Purpose | Where to Obtain / Set |
|---|---|---|---|
| `PROD_IMAGE_TAG` | Yes | Docker tag for `astro-prod-*` images (`latest` or release SHA) | Operator / CI release tag |
| `PROD_DOMAIN` | Yes | Primary website hostname (`astrosushil.com`) | DNS & domain registrar |
| `PROD_ADMIN_DOMAIN` | Yes | Admin portal hostname (`admin.astrosushil.com`) | DNS & domain registrar |
| `PROD_API_DOMAIN` | Yes | API hostname: `api.astrosushil.com` **or** `backend.astrosushil.com` | Match your DNS, mobile release config, and Razorpay webhook URL |
| `PROD_WEBSITE_API_URL` | Yes | Baked into Vite bundle (`https://<PROD_API_DOMAIN>/api/v1`) | Derived from `PROD_API_DOMAIN` |
| `PROD_ADMIN_API_URL` | Yes | Baked into Next.js bundle (`https://<PROD_API_DOMAIN>`, no `/api/v1`) | Derived from `PROD_API_DOMAIN` |
| `PROD_WEBSITE_PORT` | Yes | Loopback port for `prod-website` (default `28080`, isolated from testing `18080`) | Free host loopback port |
| `PROD_ADMIN_PORT` | Yes | Loopback port for `prod-admin` (default `28081`) | Free host loopback port |
| `PROD_API_PORT` | Yes | Loopback port for `prod-api` (default `28082`) | Free host loopback port |
| `PROD_EDGE_SUBNET` | Yes | Fixed Docker bridge CIDR for `prod_edge` (default `172.30.119.0/24`) | Non-colliding RFC1918 subnet (`ip route`) |
| `PROD_POSTGRES_IMAGE` | Yes | PostgreSQL container image (`postgres:16-alpine` or `postgres:18-alpine`) | Match target backup/restore major version |
| `PROD_*_MEM_LIMIT` / `CPUS` / `NODE_HEAP_MB` | Optional | Container memory/CPU caps & Node heap sizing | Pre-tuned in `build.env.example` for 4 vCPU / 15 GiB RAM |

---

## 2. PostgreSQL (`postgres.env` & `api.env`)

| Variable | File | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|---|
| `POSTGRES_USER` | `postgres.env` | Yes | Production DB role (e.g. `astro_prod`) | Chosen by operator |
| `POSTGRES_DB` | `postgres.env` | Yes | Production database name (`astro_sushil_prod`) | Chosen by operator |
| `POSTGRES_PASSWORD` | `postgres.env` | Yes | Role password (only applied on empty `prod_pgdata` volume) | Generate: `openssl rand -hex 24` |
| `PGDATA` | `postgres.env` | Yes | PostgreSQL data directory (`/var/lib/postgresql/data/pgdata`) | Keep template default |
| `DATABASE_URL` | `api.env` | Yes | Prisma connection URL (`postgresql://astro_prod:<pw>@prod-postgres:5432/astro_sushil_prod?schema=public`) | Built from `postgres.env` |
| `DATABASE_FORCE_UTC_SESSION` | `api.env` | No | Appends `options=-c TimeZone=UTC` (default `true`; leave unset) | Keep unset unless using PgBouncer |

---

## 3. Redis (`api.env`)

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `REDIS_URL` | Yes (forced by Compose) | Distributed locks, 24 h FX rate cache, place-timezone cache, content cache (`redis://prod-redis:6379/0`) | Internal `prod-redis` service |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_TLS_ENABLED` | No | Alternative to `REDIS_URL` for external Redis | Only if not using `prod-redis` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No | Upstash REST fallback | Only if using Upstash |

---

## 4. JWT, Session Cookies, CORS & Public URLs (`api.env`)

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `NODE_ENV` | Yes | Must be `production` (disables dev OTP, mock payments, local storage) | Forced in Compose |
| `JWT_SECRET` | Yes | >= 32 chars; signs access/refresh JWTs and CSRF HMAC tokens | Generate: `openssl rand -hex 48` |
| `STORAGE_SECRET` | Recommended | Dedicated key for signed download links (falls back to `JWT_SECRET`) | Generate: `openssl rand -hex 32` |
| `JWT_ACCESS_EXPIRES_IN` | Yes | Access token TTL (e.g. `30m`) | Auth policy |
| `JWT_REFRESH_EXPIRES_IN` | Yes | Refresh token TTL (e.g. `60d`) | Auth policy |
| `AUTH_COOKIE_SECURE` | Yes | Must be `true` in production (HTTPS-only cookies) | Required in `config/index.ts` |
| `AUTH_COOKIE_SAME_SITE` | Yes | `lax` (works across `astrosushil.com` <-> `api/backend.astrosushil.com`) | Keep `lax` |
| `AUTH_COOKIE_DOMAIN` | No | Leave unset for host-only cookies on `PROD_API_DOMAIN` | Optional `.astrosushil.com` |
| `PUBLIC_API_URL` | Yes | Exact public API URL without `/api/v1` (`https://<PROD_API_DOMAIN>`) | Match `PROD_API_DOMAIN` |
| `CORS_ORIGIN` | Yes | Comma-separated allowed origins (`https://astrosushil.com,https://www.astrosushil.com,https://admin.astrosushil.com`) | Match `PROD_DOMAIN` & `PROD_ADMIN_DOMAIN` |
| `FRONTEND_URL` | Yes | Website base URL used in WhatsApp/Email links (`https://astrosushil.com`) | Match `PROD_DOMAIN` |
| `ADMIN_URL` | Yes | Admin base URL (`https://admin.astrosushil.com`) | Match `PROD_ADMIN_DOMAIN` |
| `TRUST_PROXY` | Yes | Trusted proxy CIDR (`172.30.119.0/24`) for real client IP in rate limits/audit logs | Forced by Compose from `PROD_EDGE_SUBNET` |
| `MAINTENANCE_MODE` | No | Set `true` to return HTTP 503 on non-health endpoints | Operational toggle (`false`) |

---

## 5. AWS S3 Object Storage (`api.env`)

Production mode **refuses** local disk storage (`STORAGE_CONFIGURATION_ERROR`).

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `STORAGE_PROVIDER` | Yes | `aws` (owner decision: reuse existing AWS S3 buckets; `r2` alternative supported) | Keep `aws` |
| `AWS_STORAGE_BUCKET_NAME` | Yes | Primary production S3 bucket (e.g. `astrosushil` or `astro-sushil`) | Existing backend `.env` / AWS IAM |
| `AWS_S3_REGION_NAME` | Yes | Bucket region (`ap-south-1` or `ap-southeast-2`) | AWS S3 Console |
| `AWS_ACCESS_KEY_ID` | Yes | IAM access key (`s3:GetObject`, `PutObject`, `DeleteObject`, `ListBucket`, `PutObjectAcl`) | AWS IAM |
| `AWS_SECRET_ACCESS_KEY` | Yes | IAM secret access key | AWS IAM |
| `AWS_S3_PUBLIC_ACL` | Conditional | Public upload ACL (`public-read` default; set `none` if bucket blocks ACLs) | S3 bucket Object Ownership settings |
| `STORAGE_LEGACY_AWS_BUCKETS` | Conditional | Comma-separated `bucket:region` for legacy URLs copied into active bucket (e.g. `astrosushil:ap-south-1,astro-sushil:ap-southeast-2`) | Only if legacy URLs span multiple buckets and objects exist in active bucket |

---

## 6. Payments & Money (`api.env`)

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `RAZORPAY_KEY_ID` | Yes | **LIVE** Razorpay key (`rzp_live_...`) | Razorpay Dashboard -> API Keys (Live Mode) |
| `RAZORPAY_KEY_SECRET` | Yes | **LIVE** Razorpay key secret | Razorpay Dashboard -> API Keys (Live Mode) |
| `RAZORPAY_WEBHOOK_SECRET` | Yes | HMAC-SHA256 secret for `https://<PROD_API_DOMAIN>/api/v1/webhooks/razorpay` | Razorpay Dashboard -> Webhooks (Live Mode) |
| `EXCHANGE_RATE_API_KEY` | Recommended | `exchangerate-api.com` v6 key for USD/EUR/GBP/AED/AUD/CAD/SGD/JPY checkout (empty = INR only) | exchangerate-api.com account |
| `INVOICE_SELLER_NAME` | Yes | Legal seller name printed on GST Tax Invoices | Business registration / GST certificate |
| `INVOICE_SELLER_ADDRESS` | Yes | Seller registered address | GST certificate |
| `INVOICE_SELLER_GSTIN` | Yes | 15-character seller GSTIN | GST certificate |
| `INVOICE_SELLER_STATE` | Yes | Seller state & default place of supply (e.g. `Maharashtra`) | GST certificate |
| `INVOICE_SELLER_TAGLINE`, `INVOICE_SELLER_EMAIL`, `INVOICE_SELLER_PHONE`, `INVOICE_SELLER_WEBSITE` | Optional | Contact details printed on PDF invoice header/footer | Business details |
| `INVOICE_NUMBERING_ENABLED` | No | Leave unset (enabled); `false` pauses `INV-AS/<n>` allocation | Operational toggle |

---

## 7. AI / LLM Providers (`api.env`)

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key for report narrative generation & daily Rashi Bhavishya | Google AI Studio / GCP (production billing enabled) |
| `GEMINI_MODEL`, `REPORT_LLM_MODEL`, `REPORT_LLM_RETRY_MODEL`, `REPORT_LLM_FALLBACK_MODELS` | Optional | Override default Gemini models (`gemini-3.1-flash-lite` / `gemini-3.8-flash`) | Leave unset unless tuning |
| `LLM_PROVIDER` | Yes | `openrouter` (Jyoti AI chat) | Keep `openrouter` |
| `OPENROUTER_API_KEY` | Yes | OpenRouter key for Jyoti AI chat | openrouter.ai |
| `OPENROUTER_MODEL` | Yes | Active OpenRouter model slug (code default is retired; set a live model) | https://openrouter.ai/models |
| `OPENROUTER_FALLBACK_MODELS`, `OPENROUTER_SITE_URL`, `OPENROUTER_SITE_NAME` | Optional | Fallback models and HTTP Referer headers | openrouter.ai |
| `JYOTI_RATE_LIMIT_PER_MINUTE`, `JYOTI_DAILY_LIMIT` | Recommended | Per-user chat limits (defaults `20` / `200`) | Operational tuning |

---

## 8. Messaging: SMSLane, WhatChimp, SMTP & Firebase (`api.env`)

| Variable | Mandatory | Purpose | Where to Obtain |
|---|---|---|---|
| `SMS_PROVIDER` | Yes | Set `smslane` (or `auto`) | Keep `smslane` |
| `SMSLANE_API_KEY`, `SMSLANE_CLIENT_ID`, `SMSLANE_SENDER_ID` | Yes | DLT-compliant India SMS OTP & order alerts | SMSLane portal / old backend env |
| `SMSLANE_API_URL`, `SMS_ANNOUNCEMENT_TEMPLATE` | Optional | Custom endpoint / DLT campaign template | SMSLane |
| `WHATSAPP_PROVIDER` | Yes | Set `whatchimp` (or `auto`) | Keep `whatchimp` |
| `WHATCHIMP_API_TOKEN`, `WHATCHIMP_PHONE_NUMBER_ID` | Yes | WhatChimp WhatsApp Business API credentials | WhatChimp dashboard / old backend env |
| `WHATCHIMP_TEMPLATE_ID` | Yes | Approved OTP template ID | WhatChimp templates |
| `WHATCHIMP_ORDER_TEMPLATE_ID`, `WHATCHIMP_DIGITAL_ORDER_TEMPLATE_ID`, `WHATCHIMP_REPORT_ORDER_CONFIRMED_TEMPLATE_ID`, `WHATCHIMP_REPORT_TEMPLATE_ID`, `WHATCHIMP_BOOKING_CONFIRMED_TEMPLATE_ID`, `WHATCHIMP_BOOKING_UPDATED_TEMPLATE_ID`, `WHATCHIMP_CONSULTATION_REMINDER_TEMPLATE_ID`, `WHATCHIMP_CONSULTATION_RESCHEDULE_TEMPLATE_ID` | Yes | Approved transactional WhatsApp template IDs | WhatChimp templates / old backend env |
| `WHATCHIMP_ANNOUNCEMENT_TEMPLATE_ID` | Optional | Approved template ID for Admin Notification Campaigns | WhatChimp |
| `WHATSAPP_VERIFY_TOKEN` | Yes | Meta WhatsApp webhook verify token (`/api/v1/webhooks/whatsapp`) | Meta App Dashboard |
| `EMAIL_PROVIDER` | Yes | Set `smtp` (or `auto`) | Keep `smtp` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Yes | Transactional email & email OTP delivery | Production SMTP provider / old backend env |
| `ADMIN_EMAIL`, `ADMIN_PHONE` | Yes | Staff copy recipients for orders, bookings, inquiries | Operations mailbox & phone |
| `FIREBASE_SERVICE_ACCOUNT_FILE` **or** (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) | Yes (for mobile push) | FCM HTTP v1 service account credentials | Firebase Console -> Project Settings -> Service Accounts |

---

## 9. Variables That MUST Stay Disabled / Unset in Production

- `DEPLOYMENT_ENVIRONMENT`: **MUST BE UNSET** (setting `testing` blocks `rzp_live_*` keys).
- `ALLOW_DEV_MASTER_OTP` / `DEV_MASTER_OTP`: **MUST BE `false` / UNSET** (never enable master OTP in production).
- `MESSAGING_RECIPIENT_ALLOWLIST_ENABLED`: **MUST BE `false` / UNSET** (otherwise customers are blocked with `RECIPIENT_NOT_ALLOWLISTED`).
- `AUTO_DELIVER_WHEN_READY`: **MUST BE `false` / UNSET** (keeps `REPORT_SEND_DELAY_HOURS=24` and prevents in-API report execution).
- `REPORT_INSTANT_EXECUTION`: **MUST BE `false`** (forced by `docker-compose.production.yml` so only `prod-worker` runs `xelatex`).
- `VITE_DEPLOY_ENV`, `VITE_NOINDEX`: **MUST BE EMPTY** in production `apps/website` build so SEO meta, sitemap, and production analytics remain active.
- `MONGODB_URL`: **NOT** placed in `api.env`; supplied interactively or transiently only during the one-time `migrate-production-from-mongo.sh` run.
