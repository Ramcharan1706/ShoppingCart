# Swathi 0.4.2 — consolidated standalone ecommerce store

A React/TypeScript storefront for Indian dresses, jewellery and accessories. Includes catalogue, collections, stock by size, wishlist/cart, coupons, customer accounts, orders, returns/refunds, admin, receipts and checkout. The standalone app does not require ChatGPT or a Node server in production.

## 1. Final stack

| Provider | Responsibility |
|---|---|
| Cloudflare Workers | Static storefront, TypeScript API, immutable public product-image cache |
| Neon | One PostgreSQL database for all shop and commerce records; hosted Better Auth; private S3-compatible Object Storage |
| Resend | Neon Auth verification/recovery emails through SMTP; order emails through REST |
| Razorpay | Hosted checkout, signed webhooks, refunds |

React and Vite build the storefront; the Neon serverless driver connects to Postgres over HTTP. Local development uses embedded PostgreSQL (PGlite), not another hosted database. The production app uses exactly the four providers above.

**Cost objective:** zero fixed monthly subscription for a small store within free allowances, not a guarantee. Neon Free currently includes 1 GB Postgres, 100 CU-hours, 60,000 monthly active users, 5 GB object storage and **5 GB shared monthly public egress per project**. Image reads consume that shared allowance; cache hit rates and quota exhaustion must be monitored. Excess egress can suspend compute. Cloudflare Workers Free allows 100,000 Worker requests/day and 10 ms CPU/invocation; static assets are served separately. Resend Free has 3,000 emails/month and 100/day. Razorpay standard domestic payment fees are 2% + applicable GST; actual terms may differ. Domain registration/renewal, paid upgrades and fees are not included. The free tiers provide no production uptime guarantee.

## 2. Local demo (no accounts or live secrets needed)

Use Node.js 24 LTS and npm. Extract the archive and run:

```sh
npm ci
npm run check
npm run dev
```

Open http://127.0.0.1:8787. The preview binds only to localhost and saves its embedded demo database and demo product images under gitignored `.local-demo/`. It never charges a card or sends production OTPs. Demo users are separate from real users.

For a demo-only admin, generate a password hash and export it before `npm run dev`:

```sh
read -rsp "Demo admin password: " PW; echo
export ADMIN_PASSWORD_HASH="$(printf '%s' "$PW" | npm run --silent admin:hash)"
unset PW
export ADMIN_EMAIL=owner@example.com
npm run dev
```

Do not reuse this password in the live store. The production Worker always runs in managed-auth mode and never accepts demo hashes. Delete `.local-demo/` only if you intentionally want to reset local demo data.

## 3. Create a Neon project

Use separate staging and production projects/branches; use a region that supports both Auth and Object Storage (for example AWS Singapore). Copy the branch's TLS-enabled PostgreSQL connection URI. Keep the project owner's connection URI private. Run the explicit schema migration against the intended branch:

```sh
# Set DATABASE_URL privately in your shell (the Neon TLS URI includes sslmode=require).
npm run db:migrate
```

The migration creates shop tables, rate limits, sessions, newsletter, catalogue, inventory reservations, orders and refund functions in one PostgreSQL database. It is repeatable and preserves existing commerce rows in the selected database. Demo credential tables are excluded. Use a restricted application database role with the necessary table and function access for the Worker; provision/review grants separately as appropriate. Never expose the database URI to the browser. Do not enable Neon Data API access to shop tables.

### Neon managed authentication

1. Under Settings → Better Auth, enable email/password sign-up and sign-in, **Verify at Sign-up**, and choose **Verification code** for email verification. Enable the Email OTP plugin. Turn on **Revoke sessions on password reset**.
2. Add the exact staging/production Worker origin (including scheme) as a trusted domain. Disable localhost access for production after testing. Copy the exact branch Auth base URL to `NEON_AUTH_BASE_URL` (such as `https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth`).
3. For initial testing, use Neon's default shared SMTP; Resend is not needed for this test. Configure the verified Resend sender and SMTP below before opening checkout. Test signup, confirmation, sign-in, resend, recovery and logout. After confirmation, if Neon has not issued a session, the UI asks the shopper to sign in. Only verified email/password identities can access the managed store. Mobile numbers are contact/delivery information, never login aliases in production.
4. Create and verify a private administrator account **before** setting the provider user ID. Setting only ADMIN_EMAIL now allows the initial verified signup but grants no admin privileges. Do not set an ADMIN_USER_ID placeholder. After setting the exact ID, sign in again. Copy the exact ID from Neon managed-auth users into `ADMIN_USER_ID` and that verified email into `ADMIN_EMAIL`. A verified email alone, claimed role, forwarded header or unverified identity is insufficient for admin. Protect provider dashboards with MFA; consider separate Cloudflare Access protection for high-privilege administration. Verify a customer cannot call any admin API.
5. In-app reset revokes the user's shop sessions in Postgres. Shop session identifiers are opaque, hashed at rest, HttpOnly, same-origin, HTTPS-secure; customer expiry is 12h and admin 4h. For account disabling or password changes directly in Neon, revoke the independent shop sessions too:

```sql
DELETE FROM auth_sessions
WHERE uid IN (SELECT uid FROM managed_users WHERE provider_id = 'actual-provider-user-id');
```

Administrator recovery should be handled privately through the auth provider and shop session revocation; protect the administrator email account and never share it. Neon Auth availability/settings and actual provider responses must be verified in staging.

### Neon Object Storage

Create a **private** bucket named e.g. `swathi-images` on the same branch. Generate a scoped branch storage credential with read/write permissions; copy the S3 endpoint, region, access key and secret from Neon. No AWS account is required. Credentials expire — monitor expiry and rotate before the deadline.

The Worker signs path-style S3 GET/PUT calls, uploads JPG/PNG/WebP up to 4 MB from the admin dashboard, and serves them via the existing `/api/images/<generated-id>.<extension>` paths. It exposes only product image keys, not arbitrary bucket access or private data. Cloudflare cache stores public immutable images; never place customer documents in this bucket. Neon Object Storage is region-specific and the cache does not eliminate all egress. Monitor shared egress and storage quotas.

## 4. Resend

Verify a domain you control with Resend. If you have no domain, budget for its registration; a default Worker hostname is not a verified sender domain.

Configure Neon Better Auth → Email provider → Custom SMTP:

| Setting | Value |
|---|---|
| Host | smtp.resend.com |
| Port | 465 (TLS) |
| Username | resend |
| Password | Resend sending API key |
| Sender | auth@your-verified-domain |

Set `RESEND_API_KEY` and `MAIL_FROM` in the Worker for order emails, using a restricted sending key and verified sender. The daily and monthly email quota includes auth and order mail. Test delivery to real addresses before opening checkout.

## 5. Cloudflare deploy

Build the static SPA and generate the independent Worker config. No database or bucket binding is required with Cloudflare; use the Neon secrets instead.

```sh
npx wrangler login
npm run build
export SWATHI_WORKER_NAME=swathi-store
export SWATHI_OPEN_CHECKOUT=false
npm run standalone:config -- --remote
npx wrangler deploy --config dist/standalone/wrangler.json --keep-vars
```

For the existing shoppingcart Worker, set SWATHI_WORKER_NAME=shoppingcart in Cloudflare build variables and keep SWATHI_OPEN_CHECKOUT=false. The dashboard build command is `npm run build && npm run standalone:config -- --remote`; the deploy command is `npx wrangler deploy --config dist/standalone/wrangler.json --keep-vars`. Add runtime secrets to Production, not Preview. Add the returned HTTPS origin in Neon trusted domains. Add each required secret below via the Worker dashboard or:

```sh
npx wrangler secret put DATABASE_URL --config dist/standalone/wrangler.json
npx wrangler secret put NEON_AUTH_BASE_URL --config dist/standalone/wrangler.json
# Repeat with each required setting; never commit actual secret values.
```

For local managed staging via Wrangler, build, run `npm run standalone:config`, put staging-only settings into gitignored `.dev.vars`, and run `npm start`. This mode uses the configured remote staging Neon services, not the local demo database. Keep checkout closed.

| Worker variable | Purpose |
|---|---|
| DATABASE_URL | Neon TLS Postgres URI |
| NEON_AUTH_BASE_URL | Exact Neon Auth branch URL |
| REQUIRE_EMAIL_VERIFICATION | Optional; false enables temporary unverified customer testing and closes checkout. Default true. |
| AWS_ENDPOINT_URL_S3 | Neon bucket service endpoint (not bucket URL) |
| AWS_REGION | Storage region from Neon |
| AWS_ACCESS_KEY_ID | Branch-scoped storage key |
| AWS_SECRET_ACCESS_KEY | Branch-scoped storage secret |
| NEON_STORAGE_BUCKET | Private bucket name |
| ADMIN_EMAIL, ADMIN_USER_ID | Verified admin identity |
| RESEND_API_KEY, MAIL_FROM | Restricted email sending key and verified sender |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Test or approved live key pair |
| RAZORPAY_WEBHOOK_SECRET | Independent signing secret |
| SUPPORT_EMAIL, SELLER_DETAILS | Merchant and customer support details |
| SHIPPING_POLICY, RETURN_POLICY, PRIVACY_POLICY | Merchant-approved policies |
| WHATSAPP_URL, INSTAGRAM_URL, NEWSLETTER_ENABLED | Optional store defaults; admin dashboard can override |

`AUTH_MODE=managed` and `OPEN_CHECKOUT` are generated config variables. Do not add duplicate secrets for them.

## 6. Razorpay and launch

Enable test mode first. Configure automatic capture and the HTTPS endpoint `/api/webhook` for payment.captured, order.paid and refund.processed. Make sure the webhook signing secret matches. Test checkout with test keys before using live keys. Never fulfil an order without a captured payment.

Configure real inventory, pricing, shipping/returns/privacy policy and support information. Shipping remains ₹99 below ₹1,999 and free at or above that threshold before discounts. Receipts are not automatically tax invoices.

When all staging checks pass, enable checkout explicitly:

```sh
export SWATHI_OPEN_CHECKOUT=true
npm run standalone:config -- --remote
npx wrangler deploy --config dist/standalone/wrangler.json --keep-vars
```

Set the flag to false and redeploy to stop new checkout while preserving signed webhook handling for outstanding payments.

Required staging tests: managed identity signup/login/reset, admin isolation, real image upload and retrieval, cache, quotas and Worker CPU, profile/cart across devices, concurrent stock reservations, server totals, pending/replayed/late payment callbacks, order tracking, cancellations and refunds, email delivery, responsive UI, backups and restoration. Monitor errors and remaining free allowances; set provider budget/usage alerts where available. Test with provider credentials before any live order; do not assume local mocks establish production reliability.

## 7. Upgrade from the prior standalone release

### 0.4.2: Temporary signup without email verification

Use only for pre-launch testing. Keep checkout disabled.

1. Deploy this source update using the existing Worker and deployment commands.
2. On the production Neon branch, under Auth settings for email/password, turn **Verify at Sign-up** OFF. If shown separately, turn off the requirement to verify before signing in and automatic verification emails at signup/sign-in. Leave email/password signup and sign-in enabled.
3. In Cloudflare > shoppingcart > Settings > Variables and Secrets, add a Production plain-text variable `REQUIRE_EMAIL_VERIFICATION=false`. This is optional and secure-by-default: without the literal value `false`, verification is required. Save/deploy the variable.
4. Sign in with your existing Neon email and password, or create a new customer account; the signup screen will not require an OTP. No schema migration or new account is needed for a previously registered unverified account. If the account was previously pinned as administrator, remove `ADMIN_USER_ID` temporarily to test as a customer. Keep administrator access restricted to verified, pinned identities.

This mode does not fake a verified email, grant administrator privileges to unverified accounts, or permit checkout even if checkout is otherwise configured. Recovery and later verification endpoints remain available; password reset still requires a working email provider. Unverified emails can be claimed by someone other than their owner; do not use this mode to open a live store.

To restore security, set the Worker variable to `true` or remove it, and re-enable verification and the verification-code method on the same Neon branch. Existing unverified app sessions are refused immediately when the flag is restored. Customers must verify their own addresses before accessing the store again. Do not enable checkout until email delivery, verification, and payment testing are complete.


### 0.4.1: Cloudflare compatibility repair

The previous Worker used Fetch's `redirect: "error"` option in Managed Better Auth and Neon storage. The actual Cloudflare Worker runtime rejects that option before sending the upstream request, so login/signup and image uploads failed. Version 0.4.1 uses `redirect: "manual"` and rejects non-success responses; credentials are never forwarded on redirects. This was reproduced using the actual Wrangler-built Worker, then regression-tested using intercepted HTTP requests and PGlite PostgreSQL.

Replace the source files in your existing Git repository with this archive (do not commit live secrets). Deploy in the existing Worker with the commands in section 5. No data deletion or new database migration is required for a configured 0.4.0 database. Keep existing runtime variables. The config now preserves dashboard vars and samples all Worker requests for troubleshooting; reduce sampling once verified if necessary. Neon trust and email delivery must still be checked on the real production branch. If signup still fails, use the exact displayed AUTH reference and Cloudflare Workers logs.


This is a source migration, not a live data migration. The archive contains no live database export, account credentials or uploaded product files. If this is a fresh deployment, use a new Neon branch and start normally. If an earlier deployment exists, make backups and plan a controlled migration of former shop data into Postgres, verified user identities into Neon Auth, and existing product images under their original keys; reconcile orders and inventory before cutting over. Do not copy password hashes or active previous sessions into managed production auth, or automatically map users without verified identity. Do not switch a live store until this is validated. No old provider account or data was deleted by this source cleanup.

## 8. Verification and commands

- `npm ci` — install exact locked dependencies.
- `npm run check` — lint, TypeScript and regression tests (Postgres via PGlite, mocked external providers).
- `npm run build` — production storefront.
- `npm run test:worker` — Wrangler dry-run bundle plus Cloudflare workerd/Miniflare integration smoke test with PostgreSQL and stubbed external provider HTTP endpoints.
- `npm run dev` — fully local demo, embedded PostgreSQL (no live providers).
- `npm run db:migrate` — explicit Neon schema migration, requires the intended branch `DATABASE_URL`.
- `npm run standalone:config -- --remote` — production configuration.

Official documentation: [Workers](https://developers.cloudflare.com/workers/) · [Neon managed auth](https://neon.com/docs/auth/production-checklist) · [Neon OTP](https://neon.com/docs/auth/guides/plugins/email-otp) · [Neon Object Storage](https://neon.com/docs/storage/overview) · [Neon free plan](https://neon.com/docs/introduction/plans) · [Resend](https://resend.com/pricing) · [Razorpay](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).
