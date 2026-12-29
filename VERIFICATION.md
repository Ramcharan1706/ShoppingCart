# Swathi 0.4.0 — four-provider standalone migration

## Scope

- Cloudflare Workers + static assets retained. Cloudflare D1 and R2 bindings removed.
- Neon PostgreSQL now stores both existing commerce records and all shop accounts, sessions, carts, wishlists, settings, coupons, collections, rate limits and newsletter records. The former SQLite queries were translated to PostgreSQL, with an explicit repeatable migration command.
- Neon hosted Better Auth replaces Supabase Auth. Production verification/recovery use provider OTP APIs; the application's hashed-session and admin identity controls remain. Phone verification and paid SMS/Twilio integration removed; mobile is contact/delivery data in production.
- Neon private S3-compatible Object Storage replaces R2 for uploaded product images; server-side SigV4 via aws4fetch, immutable public image paths and Cloudflare cache.
- Resend and Razorpay retained. Checkout remains disabled by default.
- SQLite/Drizzle tooling, old auth provider mock, previous migration snapshots, and stale runtime environment settings removed. New local preview uses embedded PostgreSQL; production schema excludes demo credentials.
- Original archive and any prior deployments were not modified. This is a fresh source package, not a migration of live customer data or existing provider accounts.

## Verified locally

| Check | Result |
| --- | --- |
| Fresh npm ci with final lockfile | Passed |
| ESLint | 0 errors, 4 existing warnings (2 hook dependency warnings and 2 unused callback arguments) |
| TypeScript | Passed |
| Automated regressions | 22/22 passed |
| Production Vite build | Passed |
| Cloudflare Wrangler dry-run bundle | Passed; only static assets + managed-auth/checkout-disabled config bindings; 193.70 KiB gzip |
| Local PostgreSQL demo smoke test | GET / and /api/store HTTP 200; 12 sample products; demo true, checkout false |
| Static image smoke test | Hero and product sample returned HTTP 200 |

Regression tests cover real PostgreSQL SQL execution (PGlite), Neon HTTP SQL adapter with mocked HTTP responses, hosted-auth contract mocks, OTP flow, recovery/session revocation, admin/role isolation, carts/wishlists, storefront settings, collections, inventory reservations and concurrency guards, verified payment callback replay, refunds, email-log idempotency, and signed object storage requests.

## Remaining production checks

No provider credentials or live data were supplied, so real Neon Auth/Storage, Resend delivery, Cloudflare hosted CPU consumption/cache hit rates, actual free-tier quotas, Razorpay callbacks, physical-device behavior and real payment acceptance were not tested. Follow the README staging checklist. The new auth flow intentionally requires customers to sign in after email verification if the provider does not create a trusted session. Scope and rotate Neon storage credentials, verify the exact branch Auth URL and trusted origins, protect admin accounts, and verify throughput/egress before opening payment. No fixed recurring cost is guaranteed outside provider free quotas.
