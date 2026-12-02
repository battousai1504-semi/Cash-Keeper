-- Sổ Tiêu: accounts, shared family books and synced records.
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar TEXT,
  book_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE books (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  invite_code TEXT UNIQUE,
  invite_expires_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Every synced object is a JSON record. A NULL data column marks a deletion.
CREATE TABLE records (
  book_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (book_id, kind, id)
);
CREATE INDEX records_version ON records(book_id, version);

-- Photo metadata. Bytes live in R2 when the PHOTOS bucket is bound, otherwise in the data column.
CREATE TABLE photos (
  id TEXT NOT NULL,
  variant TEXT NOT NULL,
  book_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (id, variant)
);

CREATE TABLE shortcut_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

-- One-time links opened by the shortcut so Safari can classify a capture without signing in.
CREATE TABLE quick_links (
  id TEXT PRIMARY KEY NOT NULL,
  key_hash TEXT NOT NULL,
  book_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
