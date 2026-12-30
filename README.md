# Swathi 0.5.1 — production-only storefront

React + TypeScript storefront and Cloudflare Worker API. Product catalogue, inventory, curated collections, coupons, customer profiles, carts, orders, receipts, shipping status and returns use Neon PostgreSQL. Auth is Neon managed Better Auth. Images are stored in Neon Object Storage. Resend supplies verification/recovery email through Neon SMTP and order email through its REST API. Razorpay provides live hosted checkout and signed payment/refund webhooks.

No seeded catalogue, simulated orders, local credentials, temporary verification exceptions, test-payment checkout, fixture suite or local database dependency is included. The existing editorial/category pictures are website artwork, not stock records. Products are published only from records saved in Neon.

## Upgrade: Owner and Admin

This release adds two privileged roles without any additional provider or Cloudflare variable.

| Permission | Owner | Admin |
|---|---|---|
| Products, stock, images, collections, coupons | Yes | Yes |
| Orders, customer records, sales and subscribed newsletter records | Yes | Yes |
| Storefront settings and provider connection checks | Yes | No |
| Grant or revoke administrator access | Yes | No |

The original verified identity pinned by `ADMIN_EMAIL` and `ADMIN_USER_ID` is now the sole **Owner**. Retain those existing values; do not replace or concatenate them with a new email or ID. An admin is a separate verified Neon account with a grant held in the existing Neon PostgreSQL database, not a change to the Neon Auth provider's own internal role field.

**Existing installation — run the additive migration before deploying:**

1. Open the same production Neon project/branch used by `DATABASE_URL`, then SQL Editor.
2. Paste and run all of `neon-owner-admin.sql`. This creates the access table and adds a verified-login timestamp to managed users; it is safe to rerun and does not reset the store. If the Worker uses a restricted database role, ensure that role has SELECT/INSERT/UPDATE access to the new access table and read/write access to the new column. The normal `npm run db:migrate` also includes this migration.
3. Deploy as described below. Sign out and sign in with your **existing verified owner account**.
4. Ask the new administrator to create an account, verify the email and sign in once on the upgraded store. Then use **My Account → Admin dashboard → Admin access → Grant admin access** with their exact email.
5. They must sign out and sign back in with their own password. The dashboard will show Admin rather than Owner. To remove access, open the same owner-only tab and select Remove access.

Grants are pinned to the verified provider identity and email, scoped to the configured owner and Neon branch, and checked on each privileged request. Revocation blocks existing privileged sessions on the next request; the person's account, orders and data are preserved. A fresh grant cannot reactivate an old session. Accounts that verified before the update must sign in once after upgrading to become eligible. Admins cannot grant or revoke roles, promote themselves, or alter owner-only settings. Never share the owner password, API keys or OTP. Owner identity stays pinned in your Worker configuration. External provider password/account changes may require independent shop-session revocation; protect owner and provider dashboard accounts with MFA.

## Deploy to your existing Cloudflare Worker

Use Node.js 22.13 or newer (24 LTS recommended).

1. Replace the contents of the existing GitHub repository with this source, including removing files that are absent here. Do not commit credentials. The old tests and local-only scripts are no longer part of the project.
2. In Cloudflare Workers & Pages → shoppingcart → Settings → Builds, keep these settings:
   - Build variable: `SWATHI_WORKER_NAME=shoppingcart`
   - Build variable: `SWATHI_OPEN_CHECKOUT=false` until production credentials, provider connections and actual workflows are confirmed.
   - Build command: `npm run build && npm run standalone:config -- --remote`
   - Deploy command: `npx wrangler deploy --config dist/standalone/wrangler.json --keep-vars`
3. Use **Production**, not Preview, for runtime variables/secrets. Existing variables are preserved across deployments. Remove retired `ALLOW_TEMPORARY_ADMIN`, `REQUIRE_EMAIL_VERIFICATION`, `ADMIN_PASSWORD_HASH` and `AUTH_MODE` settings. The new code never reads them.
4. Deploy. The existing workers.dev URL stays the same. The public `/api/store` endpoint reads the real catalogue; it reports unavailable instead of serving fake data if PostgreSQL is inaccessible.

For command-line deployment:
```sh
npm ci
npm run check
export SWATHI_WORKER_NAME=shoppingcart
export SWATHI_OPEN_CHECKOUT=false
npm run deploy
```

## Neon

- Use the same production branch for PostgreSQL, Auth and Object Storage. Save the TLS-enabled Neon connection URI privately in `DATABASE_URL` (`sslmode=require`).
- On an existing installation, run the additive access migration above before deploying. On a new branch, provide `DATABASE_URL` privately to the shell and run `npm run db:migrate`. This is a repeatable schema installation, not a data reset. Do not point it at the wrong branch. Back up existing data and use a restricted application database role.
- In Neon Auth enable email and password signup/sign-in, **Verify at Sign-up**, Verification code (Email OTP), and revoke sessions on password reset. Add `https://shoppingcart.swathi14.workers.dev` to trusted domains. Copy the exact branch Auth URL.
- Configure working production email delivery. Existing unverified customers and administrators must verify using a real code before signing in. Use My account → Verify your email → Resend confirmation code, enter the received code, then sign in with the existing password. The owner must use the exact verified email and provider user ID in Cloudflare. Older unverified sessions are refused. Owner password recovery is handled privately through Neon; delegated administrators use their own verified accounts.
- Create a private Object Storage bucket, e.g. `swathi-images`. Copy the branch endpoint, region and scoped read/write credentials from Neon. The Worker signs path-style S3 requests and serves immutable product images via `/api/images/`. Upload actual product JPEG, PNG or WebP pictures from the dashboard (max 4 MB). Rotate expiring credentials.

## Production runtime variables

Use Secrets for private values. Settings flagged as optional can be omitted. Never put real secrets in GitHub.

| Key | Value |
|---|---|
| DATABASE_URL | Neon TLS Postgres connection URI |
| NEON_AUTH_BASE_URL | Neon branch Auth URL |
| ADMIN_EMAIL | Your verified owner email (retain its existing value) |
| ADMIN_USER_ID | Exact owner ID from Neon Auth Users (retain its existing value) |
| AWS_ENDPOINT_URL_S3 | Neon S3 service endpoint |
| AWS_REGION | Neon storage region |
| AWS_ACCESS_KEY_ID | Neon storage credential |
| AWS_SECRET_ACCESS_KEY | Neon storage secret |
| NEON_STORAGE_BUCKET | Actual private bucket name |
| RESEND_API_KEY | Restricted sending key |
| MAIL_FROM | Verified sender, e.g. orders@your-domain |
| RAZORPAY_KEY_ID | Approved rzp_live_ key |
| RAZORPAY_KEY_SECRET | Matching live key secret |
| RAZORPAY_WEBHOOK_SECRET | Independent live webhook secret |
| SUPPORT_EMAIL | Operational customer support address |
| SELLER_DETAILS | Actual legal seller details |
| SHIPPING_POLICY | Approved shipping policy |
| RETURN_POLICY | Approved return/refund policy |
| PRIVACY_POLICY | Approved privacy policy |
| WHATSAPP_URL, INSTAGRAM_URL, NEWSLETTER_ENABLED | Optional defaults, editable in dashboard |

`OPEN_CHECKOUT` is generated from the build setting `SWATHI_OPEN_CHECKOUT`. The Worker refuses live checkout unless it is explicitly true and all required provider/config settings are present. Razorpay keys with a non-live prefix are rejected even if checkout is enabled. Setting a key is not proof of connectivity.

## Resend and Razorpay

Verify a sender domain you control in Resend (a workers.dev address is not a domain you own). Configure Neon Auth Custom SMTP with host `smtp.resend.com`, TLS port 465, username `resend`, password a restricted sending API key, and a verified sender. Configure the Worker separately for order email. Confirm actual code receipt before launch. Email delivery cannot be validated by checking configuration fields alone.

Use live Razorpay credentials, enable payment capture, and configure the live webhook:
`https://shoppingcart.swathi14.workers.dev/api/webhook`
Events: `payment.captured`, `order.paid`, `refund.processed`. Keep the matching signing secret private. The application verifies signatures, captured amounts, ownership, stock and refunds. Never fulfil an uncaptured payment.

Add actual products/prices/stock and approved seller, support and policy details via the admin/dashboard settings and Worker environment. Existing shipping logic is ₹99 below ₹1,999 and free otherwise (before discounts); verify it matches your actual business policy. Receipts are not automatically tax invoices.

After verified owner login, **Admin dashboard → Launch checks → Check live connections** performs read-only PostgreSQL, Neon bucket HEAD and live Razorpay API checks. It uses actual credentials and returns status only. Email and webhook delivery require confirmation from actual provider activity; neither is sent or created by this check. Once production readiness is confirmed, set `SWATHI_OPEN_CHECKOUT=true` in Cloudflare build variables and redeploy. A real provider acceptance/capture/refund and webhook reconciliation must be confirmed before relying on the store for orders. Keep checkout closed if any required connection fails.

## Existing database data

This release removes the demo paths and ignores legacy demo-only records rather than deleting data from a production database. The old local-only sample catalogue was never a Neon seed. The live public store returned no published products or collections at the time of the review. Actual private orders, users, coupons and draft products could not be inspected without administrator access.

If you want to remove residual records from your existing Neon branch, first back it up and use the following **read-only** SQL audit in Neon SQL Editor:
```sql
SELECT id, revision FROM shop_state
WHERE id IN ('demo', 'demo-collections');
SELECT COUNT(*) AS legacy_demo_subscriber_count
FROM newsletter_subscribers WHERE scope = 'demo';
SELECT COUNT(*) AS old_unverified_session_count FROM auth_sessions
WHERE admin_tag = 'unverified-customer-v1'
   OR admin_tag LIKE 'temporary-admin-v1:%';
SELECT COUNT(*) AS catalog_records FROM amara_products;
SELECT status, COUNT(*) AS orders FROM amara_orders GROUP BY status;
```
Do not delete any real orders or accounts based only on their status, age or names. Legacy Razorpay order IDs do not record live vs. non-live mode; reconcile them in Razorpay before approving any cleanup. The new Worker does not display legacy demo-state inventory/order records, or legacy demo-scoped newsletter subscribers.

## Verification

Source checks: `npm run check`. Build: `npm run build`. Cloudflare deploy validation can be run with `npx wrangler deploy --config dist/standalone/wrangler.json --keep-vars --dry-run` after generating the configuration. No tests, mocks, fake products or developer-only services are shipped. Live credentials are never included in the package.
