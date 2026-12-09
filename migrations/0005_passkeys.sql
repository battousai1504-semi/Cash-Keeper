-- Passkeys: sign in with Face ID / Touch ID. Only public keys are stored.
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY NOT NULL,          -- credential id (base64url)
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,              -- JWK as JSON
  alg INTEGER NOT NULL,                  -- COSE algorithm: -7 ES256 or -257 RS256
  sign_count INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX passkeys_user ON passkeys(user_id);

-- One-time challenges for creating a passkey (user_id set) or signing in with one (user_id NULL).
CREATE TABLE webauthn_challenges (
  challenge TEXT PRIMARY KEY NOT NULL,
  user_id TEXT,
  expires_at INTEGER NOT NULL
);
