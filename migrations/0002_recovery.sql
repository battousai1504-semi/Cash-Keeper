-- Recovery codes let people reset a forgotten password without email. Only a hash is stored.
ALTER TABLE users ADD COLUMN recovery_hash TEXT;
