-- The banking-app reminder gets its own secret link, so renewing the quick-scan link no longer breaks it.
ALTER TABLE users ADD COLUMN nudge_token_hash TEXT;
ALTER TABLE users ADD COLUMN nudge_token_at INTEGER;
CREATE UNIQUE INDEX users_nudge_token ON users(nudge_token_hash);
