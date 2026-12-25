# Next.js website-only staging runbook

This runbook prepares the migrated `apps/website` image for the existing isolated
testing stack. It does not deploy production, change the API, or alter the database.

## CI and deployment trigger status

`.github/workflows/ci.yml` runs on pushes to `main` and pull requests targeting `main`.
It performs builds and tests only. There is no staging provider, registry, deployment
identity, staging environment, or automatic deployment trigger configured in this
repository. Staging must therefore be started explicitly on the testing VPS.

## Website image contract

The active image is the standalone Next.js runtime:

```text
apps/website/Dockerfile
builder: npm ci && npm run build
runtime: node server.js
listen: 0.0.0.0:3000
browser API: /api/v1
server API: http://testing-api:3000/api/v1
analytics: disabled
```

`@types/node` is declared as a website development dependency because Next.js requires it
for the strict TypeScript production build. The image must not install undeclared packages
during `next build`.

The testing proxy serves the website and `/api/` on the same origin. This preserves
host-only cookies, `Origin` checks, CSRF behavior and checkout cookie paths.

## Required testing environment

Before starting, verify that the testing API environment contains only testing values:

- `NODE_ENV=production` and `DEPLOYMENT_ENVIRONMENT=testing`.
- `CORS_ORIGIN` contains the exact HTTPS website testing origin.
- `FRONTEND_URL` and `PUBLIC_API_URL` point to testing hosts, never `astrosushil.com`.
- `AUTH_COOKIE_SECURE=true` and `AUTH_COOKIE_SAME_SITE=lax`.
- `MESSAGING_RECIPIENT_ALLOWLIST_ENABLED=true` with only approved test recipients.
- OTP uses a testing SMTP/SMS provider or approved test recipient.
- Razorpay uses `rzp_test_...` credentials and a test webhook secret.
- Storage uses a dedicated testing bucket; production bucket names remain forbidden.

The website build must use `NEXT_PUBLIC_API_URL=/api/v1`,
`NEXT_PUBLIC_APP_ENV=testing`, `NEXT_PUBLIC_ENABLE_TRACKING=false`, and empty Meta Pixel
IDs. Do not provide production analytics identifiers.

## Build and start on the testing VPS

Run from the testing checkout, after reviewing the diff and preserving the current Vite
image digest:

```bash
export TESTING_ROOT=/opt/astro-sushil/testing
export TC="docker compose --project-name astro_testing \
  --env-file "$TESTING_ROOT/env/build.env" \
  --env-file "$TESTING_ROOT/env/proxy.env" \
  -f "$TESTING_ROOT/repo/docker-compose.testing.yml""

docker context show
$TC config
$TC build testing-website
$TC up -d testing-website testing-proxy
$TC ps
sudo "$TESTING_ROOT/repo/infrastructure/testing/scripts/verify-testing.sh"
```

The compose file passes `/api/v1` as the browser API base, disables tracking, and
connects the running website container to `http://testing-api:3000/api/v1` for Server
Components. The image build itself does not require a live API.

## Verification commands

Use the HTTPS testing hostname, not the production hostname:

```bash
TEST_URL=https://test.example.com

curl --fail --silent --show-error "$TEST_URL/healthz"
curl --fail --silent --show-error -D - "$TEST_URL/" -o /tmp/website.html
curl --fail --silent --show-error "$TEST_URL/robots.txt"
curl --fail --silent --show-error "$TEST_URL/sitemap.xml" -o /tmp/sitemap.xml
curl --fail --silent --show-error "$TEST_URL/api/v1/health"

grep -E "noindex|canonical|og:title|twitter:card" /tmp/website.html
grep -E "googletagmanager|facebook\.com/tr|clarity" /tmp/website.html && \
  echo 'unexpected tracking markup' && exit 1 || true
```

Then run the approved isolated browser and API suites. Authentication and payment flows
remain blocked unless the testing OTP provider, synthetic accounts and Razorpay test
credentials are configured and verified.

## Vite rollback preservation

Before replacing the website service, record the current Vite image by immutable digest:

```bash
docker image inspect astro-testing-website:"$OLD_TESTING_IMAGE_TAG" \
  --format '{{index .RepoDigests 0}}' > /tmp/astro-sushil-vite-website.digest
```

Do not delete that image or its digest. If the Next.js canary fails, restore the previous
testing compose checkout/image tag and run:

```bash
$TC stop testing-website testing-proxy
$TC up -d testing-website testing-proxy
$TC ps
sudo "$TESTING_ROOT/repo/infrastructure/testing/scripts/verify-testing.sh"
```

For a production rollback, use the existing production Vite image and production release
procedure; this runbook never changes production services or traffic.
