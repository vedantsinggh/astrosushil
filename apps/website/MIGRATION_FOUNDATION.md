# Next.js migration foundation

Branch: `feature/nextjs-migration`
Baseline: `98f5291cfd61247602b8bf741a3ba0ec723ba81e`

This step adds only the App Router foundation. The existing React/Vite implementation remains in `src/` and its original Vite commands remain available as `dev:vite`, `build:vite`, and `preview:vite`. The existing Dockerfile is unchanged for rollback.

## Decisions

- Next.js `16.4.6` matches the existing Admin major/minor and supports the repository's React `19.2.4` and Node `20.9+` requirement.
- TypeScript `5.3.3` is used with `strict: true` for foundation files.
- No production API is contacted during a foundation build when `ASTRO_API_BASE_URL` is unset.
- Public Server Components use revalidation; browser/session and personalized requests use `cache: no-store`.
- Cookie authentication remains authoritative. The browser helper preserves `credentials: include` and CSRF header behavior.
- The root-level `[slug]` route is retained for legacy blog URL compatibility. Blog content is not considered migrated yet.
- No Admin-controlled content is hardcoded into the foundation.
- The remaining legacy JSX is isolated behind focused client boundaries only where browser state, Zustand or interactive widgets require it. It is not treated as strict-TypeScript parity.

## Known baseline blockers

- The API build requires a generated Prisma client; `prisma generate` was blocked by unavailable Prisma engine download access.
- API integration tests require isolated PostgreSQL and Redis and were not treated as passed.
- The Vite build currently fetches sitemap content from the production hostname when no isolated API URL is configured.
- Website runtime, Lighthouse, UI screenshots, and end-to-end auth/checkout/payment verification remain unresolved baseline checks.
- Existing website/Admin lint warnings and pinned dependency audit findings remain unchanged.

## Homepage migration progress

- The homepage route now uses an App Router Server Component and native `generateMetadata`, including canonical, Open Graph, Twitter, and website JSON-LD metadata.
- Home banners are fetched through a typed server API helper with 300-second revalidation. If `ASTRO_API_BASE_URL` is absent, the build does not contact production and banner content is left empty rather than replaced with production-like fixtures.
- The hero is now a focused strict-TypeScript Client Component with native `next/link` navigation, responsive desktop/mobile rendering, indicators, and rotation.
- `PublicHomeClient.tsx` has been removed. The remaining legacy homepage sections are temporarily isolated in `HomepageLegacySections.tsx`, a narrow `MemoryRouter` adapter for the sections not yet converted. This is not final native migration or proof of visual/API parity; it is the next bounded refactoring target.
- About, Services, Contact, Policies, Blogs, Products, Consultations, Courses, Reports, and Webinars remain pending public-page migration.

## Homepage navigation batch

- The homepage composition is now `src/app/home/HomepageSections.tsx`; the former `HomepageLegacySections.tsx` and its `MemoryRouter` have been removed.
- Homepage section navigation now uses `next/navigation` or `next/link` for About, Solutions, Online Astrology, Kundli, Consultations, Webinar banner, Courses, Featured Products and Blogs.
- The section implementations themselves still contain legacy JSX and client-side store fetching. They compile through the repository's transitional `allowJs` boundary and are not yet strict-TypeScript Server/Client Component migrations. Dynamic Admin content and visual parity remain unverified without the isolated API.

## Public route parity checklist

| Route group                                                                                           | App Router owner                    | Current state                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                                                                   | `src/app/page.tsx`                  | Native shell/metadata/hero; remaining sections use focused legacy client components with native navigation                                                                               |
| `/about-us/`, `/services/`, `/contact-us/`                                                            | route `page.tsx` files              | Mounted and HTTP-verified; interactive bodies remain legacy client components                                                                                                            |
| Policy routes                                                                                         | route `page.tsx` files              | Terms, privacy, shipping/delivery and cancellation/refund mounted with server metadata                                                                                                   |
| `/blog/`                                                                                              | `src/app/blog/page.tsx`             | Mounted with existing search/filter client behavior and native blog-card links                                                                                                           |
| `/<blog-slug>/`                                                                                       | `src/app/[slug]/page.tsx`           | Server-rendered content, metadata and real 404 when API returns no blog                                                                                                                  |
| `/courses/`, `/webinars/`, `/products/`, `/online-consultations/`, `/personalized-astrology-reports/` | route `page.tsx` files              | Mounted and build/HTTP-verified; list bodies remain client store integrations                                                                                                            |
| Dynamic detail routes                                                                                 | `src/app/**/[slug]/page.tsx` owners | Route owners now exist for course, webinar, webinar-series, product/category, shop, consultation detail, appointment and report detail; interactive bodies use focused client components |

Runtime API-dependent content, Admin ordering/pricing/media, checkout, authentication and visual parity remain unverified without isolated staging services. No production data or credentials were used.

## Dynamic-route verification status

- Production build includes all dynamic route owners and passes strict TypeScript compilation.
- Detail-route requests with unavailable API services currently render the component's error/loading state with HTTP 200 because the legacy client stores cannot distinguish an unavailable API from a missing record before rendering. This is explicitly not counted as 404 parity.
- A follow-up server data-loader pass is required to return `notFound()` only for authoritative backend 404 responses while preserving 5xx/network failures as error states. It must also avoid duplicate client/server requests by passing prefetched records into the interactive components.

## Server loader implementation

- `lib/api/server.ts` now exposes typed loaders for course, product, webinar, webinar-series, consultation and report details. Results distinguish `ok`, `missing`, `failed` and `unavailable`.
- Dynamic detail pages use `notFound()` only for an authoritative HTTP 404. HTTP 5xx, malformed JSON and network/unconfigured-API failures throw an error path rather than rendering a misleading 200 page.
- Route metadata uses the same server loader contract and Next fetch memoization for route-specific title, description and canonical URL. Prefetched detail data is passed to the focused Client Component, which skips its store request when initial data is present.
- Isolated automated loader tests cover success, 404, 5xx, malformed JSON and network failure behavior: `npm run test:loaders`.
- With no isolated API configured, local requests to dynamic detail routes correctly return HTTP 500 as unavailable-service behavior; authoritative 404 behavior is covered by fixtures but remains pending live API verification.

## Interactive route progress

- Native route owners now exist for `/login/`, `/register/`, `/cart/`, `/checkout/`, `/thank-you/` and `/order-success/`.
- Existing cookie authentication, CSRF token acquisition, refresh, guest-cart transfer, checkout OTP and Razorpay verification utilities remain the source of truth; no token or payment logic was duplicated.
- Local production-server checks returned HTTP 200 for those route owners and HTTP 404 for an unknown route. No real OTP, notification or payment was attempted.
- Customer dashboard, order detail, My Webinars, birth-profile/account views, Kundli flows and remaining protected report/booking interactions still require dedicated native route conversion and isolated authenticated verification.
- The Vite reference remains available through the existing `dev:vite`, `build:vite` and `preview:vite` commands; legacy dependencies remain until all dependent flows are migrated.

## Kundli scope decision

- Free Kundli routes are mounted at `/free-online-kundli/` and `/kundli/report/` without a mandatory login gate.
- Daily horoscope is mounted at `/reports/daily/`.
- Kundli Matching is intentionally excluded from the Next.js application. `/kundli-matching/` and `/kundli-match/report/` return HTTP 404 and are not included in the Next sitemap.
- Matching links, homepage promotional controls and Free Kundli FAQ copy were removed from the active Next.js website surface. Backend matching APIs and legacy Vite source were not modified.

## Protected feature batch

- `/dashboard/`, `/dashboard/orders/[orderId]/` and `/my-webinars/` now have native App Router owners with a focused cookie-session guard. The dashboard preserves profile, address, birth-profile, wishlist, downloads, reports, order and consultation panels from the existing implementation.
- The protected order-detail, order-list, wishlist, consultation-history, profile-dropdown, logout-confirmation and My Webinars components now use `next/navigation`/`next/link`; no React Router navigation remains in these active paths.
- Supported legacy owners were added for `/course`, `/product`, consultation/contact/report success pages and `/report-order/[slug]`. `/course` and `/product` redirect to their canonical plural routes.
- Payment verification now rejects incomplete Razorpay verification tuples before calling the backend. Cookie credentials, CSRF handling, guest checkout OTP flow and backend-authoritative payment verification remain unchanged.
- `lib/security/request-policy.ts` centralizes the tested private-request, guest-checkout-OTP and payment-verification invariants. `npm run test:loaders` now passes eleven isolated loader, security-policy and route-inventory tests.

## Current verification and blockers

- Passed: strict TypeScript, production build, lint with seven pre-existing hook warnings, and eight isolated loader/security-policy tests.
- Local HTTP verification: homepage and Free Kundli return 200; `/kundli-matching/`, `/kundli-match/report/` and `/reports/match/` return 404; legacy course/product redirects resolve to `/courses/` and `/products/`; supported success/report routes have route owners.
- Protected routes intentionally return a shell HTTP 200 before browser session bootstrap and then redirect unauthenticated users client-side. Private panels do not render until the cookie session is initialized; server-level authenticated HTTP verification remains blocked without an isolated auth service.
- Live authenticated verification remains blocked: no isolated API/PostgreSQL/Redis, OTP provider, sandbox Razorpay credentials or synthetic authenticated session were available. Consequently authentication, CSRF, guest checkout transfer, consultation booking/payment, report generation/download, invoices and private-data end-to-end behavior are not claimed as fully verified.
- Remaining migration debt: active legacy JSX/JS files still exist behind client boundaries, and `react-router-dom`/`react-helmet-async` remain package dependencies for the preserved Vite rollback reference. They are not imported by the active Next route tree where migrated, but package removal is deferred until the Vite reference is deliberately retired.
- The wildcard `*.jsx` module declaration was removed. Next's strict compiler now resolves the active JSX imports directly; however, those imported legacy files are still JavaScript and are not yet equivalent to a complete strict TSX conversion.
- Dependency review: `cross-spawn@7.0.6` was resolved transitively by website ESLint and is below the current patched 7.1.x line. A website-only `cross-spawn:^7.1.1` override and lockfile resolution to `7.1.2` were added. The installed `node_modules` remains stale at `7.0.6`; a network-enabled `npm ci` is required before treating the local install as remediated. `npm audit` could not reach the registry from this environment.
- Infrastructure review: Docker CLI 29.10.1 is installed, but Docker Engine is unavailable (`//./pipe/docker_engine` does not exist). The repository's isolated compose stack therefore could not start. Required prerequisites are a running Docker Desktop/Engine, generated testing env files under `TESTING_ROOT`, and test-only S3/R2, Razorpay test keys, OTP recipients and HTTPS hostname as documented in `infrastructure/testing/README.md`.
- The compiler transitive scan currently reports 174 reachable modules: 155 TypeScript modules and 19 JavaScript/JSX modules. This batch converted Login, Signup and the Free Kundli Basic Details component with typed OTP/session and chart-data boundaries. The exact generated inventory is maintained in `MIGRATION_LEGACY_MODULES.txt`; it is regenerated from `tsc --listFilesOnly` after each conversion batch. The remaining legacy owners are concentrated in About/Contact, consultation booking/details, product category/detail pages, reports, checkout, Kundli generation/chart/dosha components, webinar detail, Birth Profiles and order/report detail flows. The remaining files are not claimed as strict TypeScript.
