# Swathi 0.4.2 — verification

## Temporary signup configuration
- Managed Neon Auth remains the source of truth. When the Worker runtime variable `REQUIRE_EMAIL_VERIFICATION=false` is explicitly set and Neon permits unverified sign-in, customers can register and sign in with email/password without an OTP.
- No database/schema change, fake verified status, local production password storage or broad security bypass. A distinct tag on the existing session record identifies unverified sessions, and restoring the flag blocks them immediately. The administrator continues to require an email-verified identity matching both the pinned Neon user ID and email address.
- Checkout remains closed in temporary mode regardless of payment configuration. Password recovery still requires email delivery. OTP settings can be restored later.
- The 0.4.1 Cloudflare fetch redirect fix, diagnostics, eight-character password minimum and dashboard variable preservation remain intact.

## Verification
| Check | Result |
|---|---|
| npm run check | 27/27 regression tests passed; TypeScript passed; 0 lint errors (4 pre-existing warnings) |
| Additional no-OTP storefront UI test | 1/1 passed; signup opens customer profile with no code field, correctly labels unverified email |
| Production Vite build | Passed |
| Wrangler 4.92.0 dry-run | Passed; 195.01 KiB gzip |
| Cloudflare workerd/Miniflare with required OTP | Passed |
| Cloudflare workerd/Miniflare with temporary no-OTP | Passed; no OTP API call, unverified customer login, checkout off even with otherwise valid payment settings, admin isolation |

New regression covers existing unverified Neon accounts, password checking, admin privilege protection, re-enabling verification, recovery of previous accounts by real verification, and denial of unverified sessions. Total 28 regression/UI tests passed. Worker tests use a real local PostgreSQL implementation and simulated HTTP providers, not live production credentials.

## Deployment and limits
Deploy this source to the existing Worker, add `REQUIRE_EMAIL_VERIFICATION=false` to Production and disable Verify at Sign-up on the matching Neon branch. See README. No live Neon or Cloudflare changes were made; GitHub access was unavailable. Verify the existing account password/login on the deployed site. Never accept real customer orders in temporary mode. Turn verification back on before launch. Do not set an unverified account as administrator; temporarily unset ADMIN_USER_ID (if needed) to test the same account as a normal customer.
