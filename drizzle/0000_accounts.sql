CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  login_email TEXT UNIQUE,
  password_hash TEXT,
  apple_subject TEXT UNIQUE,
  CHECK (
    (login_email IS NOT NULL AND password_hash IS NOT NULL AND apple_subject IS NULL)
    OR (login_email IS NULL AND password_hash IS NULL AND apple_subject IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE account_sessions (
  secret_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_sessions_expiration ON account_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE apple_challenges (
  secret_hash TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX apple_challenges_expiration ON apple_challenges(expires_at);
--> statement-breakpoint
CREATE TABLE auth_limits (
  key TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX auth_limits_expiration ON auth_limits(expires_at);
