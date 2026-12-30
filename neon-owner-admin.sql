-- Run once on the existing production Neon branch before deploying Swathi 0.5.1.
-- Additive only; no account, inventory or order data is deleted.
BEGIN;
ALTER TABLE managed_users ADD COLUMN IF NOT EXISTS verified_at text;

CREATE INDEX IF NOT EXISTS managed_users_provider_email_idx ON managed_users(provider,email);

CREATE TABLE IF NOT EXISTS shop_admin_access (
     uid text PRIMARY KEY REFERENCES managed_users(uid),
     provider text NOT NULL,
     email text NOT NULL,
     grant_id uuid NOT NULL,
     owner_tag text NOT NULL,
     granted_at text NOT NULL,
     revoked_at text
  );

CREATE INDEX IF NOT EXISTS shop_admin_access_owner_idx ON shop_admin_access(owner_tag,provider) WHERE revoked_at IS NULL;
COMMIT;
