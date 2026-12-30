// Production PostgreSQL shop state.
export const stateMigration = [
  "CREATE TABLE IF NOT EXISTS \"accounts\" (\n\t\"uid\" text PRIMARY KEY NOT NULL,\n\t\"email\" text NOT NULL,\n\t\"name\" text NOT NULL,\n\t\"address\" text,\n\t\"saved\" text DEFAULT '[]' NOT NULL,\n\t\"bag\" text DEFAULT '[]' NOT NULL,\n\t\"version\" integer DEFAULT 1 NOT NULL,\n\t\"created\" text NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS \"mail_log\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"status\" text NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS \"shop_state\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"value\" text NOT NULL,\n\t\"revision\" integer DEFAULT 1 NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS \"auth_rate\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"count\" integer NOT NULL,\n\t\"expires\" integer NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS \"auth_sessions\" (\n\t\"token\" text PRIMARY KEY NOT NULL,\n\t\"uid\" text NOT NULL,\n\t\"expires\" integer NOT NULL,\n\t\"admin_tag\" text\n)",
  "CREATE TABLE IF NOT EXISTS \"managed_users\" (\n\t\"uid\" text PRIMARY KEY NOT NULL,\n\t\"provider\" text NOT NULL,\n\t\"provider_id\" text NOT NULL,\n\t\"email\" text NOT NULL,\n\t\"phone\" text DEFAULT '' NOT NULL,\n\t\"phone_verified\" integer DEFAULT 0 NOT NULL\n)",
  "CREATE INDEX IF NOT EXISTS \"auth_rate_expires\" ON \"auth_rate\" (\"expires\")",
  "CREATE INDEX IF NOT EXISTS \"auth_sessions_uid\" ON \"auth_sessions\" (\"uid\")",
  "CREATE INDEX IF NOT EXISTS \"auth_sessions_expires\" ON \"auth_sessions\" (\"expires\")",
  "CREATE TABLE IF NOT EXISTS \"newsletter_subscribers\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"scope\" text NOT NULL,\n\t\"email\" text NOT NULL,\n\t\"created\" text NOT NULL\n)"
];
stateMigration.push(`CREATE TABLE IF NOT EXISTS signup_contacts (provider text NOT NULL,provider_id text NOT NULL,phone text NOT NULL,PRIMARY KEY(provider,provider_id))`);


// Additive production access schema: existing users and commerce records remain intact.
export const accessMigration = [
  "ALTER TABLE managed_users ADD COLUMN IF NOT EXISTS verified_at text",
  "CREATE INDEX IF NOT EXISTS managed_users_provider_email_idx ON managed_users(provider,email)",
  `CREATE TABLE IF NOT EXISTS shop_admin_access (
     uid text PRIMARY KEY REFERENCES managed_users(uid),
     provider text NOT NULL,
     email text NOT NULL,
     grant_id uuid NOT NULL,
     owner_tag text NOT NULL,
     granted_at text NOT NULL,
     revoked_at text
  )`,
  "CREATE INDEX IF NOT EXISTS shop_admin_access_owner_idx ON shop_admin_access(owner_tag,provider) WHERE revoked_at IS NULL"
];
stateMigration.push(...accessMigration);
