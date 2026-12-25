# Testing stack: frontend builds

The customer website (`apps/website`) and Admin (`apps/admin`) are both Next.js
applications. The testing proxy serves each application and forwards `/api/` to the
isolated API on the same origin.

## Website build arguments

| Variable | Testing value | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `/api/v1` | Browser requests use the same-origin proxy. |
| `NEXT_PUBLIC_APP_ENV` | `testing` | Explicit non-production environment. |
| `NEXT_PUBLIC_ENABLE_TRACKING` | `false` | Disables Meta, Google and Clarity delivery. |
| `NEXT_PUBLIC_META_PIXEL_ID_PRIMARY` | empty | No production pixel identifier in staging. |
| `NEXT_PUBLIC_META_PIXEL_ID_SECONDARY` | empty | No production pixel identifier in staging. |
| `ASTRO_API_BASE_URL` | `http://testing-api:3000/api/v1` at runtime | Server Component API reads. |

The image is built with `npm ci` and `npm run build`, then runs
`node server.js` from the Next.js standalone output on port 3000. The image build does
not require a live API. The runtime container receives the internal API URL through the
compose environment.

Private pages retain route-level `noindex` metadata. The testing proxy additionally
sends `X-Robots-Tag: noindex, nofollow, noarchive` and serves a disallow-all
`robots.txt`.

## Admin build arguments

| Variable | Testing value | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `/` | Admin browser requests use the same-origin proxy. |
| `NEXT_PUBLIC_APP_ENV` | `testing` | Shows the existing testing environment indicator. |

## Same-origin security contract

The website and Admin origins call `/api/v1/...` through the proxy. This preserves
host-only cookies, `Origin` validation, CSRF behavior and checkout cookie paths. The API
environment must list the exact HTTPS website and Admin origins in `CORS_ORIGIN`, use
`AUTH_COOKIE_SECURE=true`, and keep `AUTH_COOKIE_SAME_SITE=lax`.

## Rebuild rules

Rebuild the website image when website source, `NEXT_PUBLIC_API_URL`, environment or
tracking settings change. A hostname-only change does not require a rebuild when the
same-origin `/api/v1` build is used; update `CORS_ORIGIN`, `PUBLIC_API_URL`,
`FRONTEND_URL` and `ADMIN_URL`, then restart the API/proxy.

Do not build a staging image with a production API URL or production analytics IDs.
The existing Vite source and image remain the rollback reference and must not be
deleted or overwritten until the Next.js staging canary is accepted.
