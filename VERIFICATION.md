# Swathi 0.4.1 — verification

## Root cause reproduced and repaired
- The Wrangler-bundled Worker threw: `TypeError: Invalid redirect value, must be one of "follow" or "manual"`. Both Neon Auth and object storage used `redirect: "error"`. This error occurs before an upstream request, explaining an `AUTH-PROVIDER` error and potentially empty Neon logs.
- Replaced the unsupported redirect option with `manual`, expressly rejecting redirects; credentials cannot follow a redirect. Applied the same no-redirect policy to other credential-bearing provider requests.
- An administrator email alone no longer blocks the first verified registration. Admin privilege still requires matching verified provider ID and email, with a new login after configuration.
- Trusted-origin rejection now displays AUTH-ORIGIN rather than invalid credentials. Eight-character minimum passwords retained.
- Generated Wrangler config preserves dashboard variables, enables full sampling for debugging, and leaves checkout closed. No schema or data changes required for a working 0.4.0 database.

## Verified
| Test | Result |
|---|---|
| npm run check | 26/26 tests passed, TypeScript passed, 0 lint errors (4 pre-existing warnings) |
| npm run build | Passed |
| Wrangler 4.92.0 dry-run | Passed, 194.73 KiB gzip |
| Cloudflare workerd/Miniflare runtime smoke | Passed: PostgreSQL HTTP adapter, signup, OTP, login, verified identity, admin/non-admin authorization, logout, signed image PUT/GET, rejected auth/storage redirects; 53 intercepted DB, 5 Auth, 3 storage calls |
| Live storefront | Homepage and account screen load |

The Worker smoke test runs the actual deployed-style bundle, uses real embedded PostgreSQL execution, and mocks the network to Neon Auth and S3. It verifies runtime compatibility, not actual provider availability or email delivery.

## Remaining
This update has not been pushed or deployed to the user's Cloudflare Worker. No authenticated GitHub repository or Neon project was available. After deployment, verify the exact production trusted origin, Auth settings, registration and delivery, actual bucket access, payment test mode and webhook. Keep checkout disabled until these pass. No live data, secrets, or order payments were modified.
