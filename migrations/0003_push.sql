-- Web push: one row per device that allowed notifications.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- Server-wide values such as the VAPID key pair, created on first use.
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

-- Reminder settings. reminder_hour is the local hour (0-23) or NULL when off;
-- tz_offset is minutes east of UTC (Vietnam: 420).
ALTER TABLE users ADD COLUMN reminder_hour INTEGER;
ALTER TABLE users ADD COLUMN budget_alerts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN tz_offset INTEGER NOT NULL DEFAULT 420;
ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'vi';
-- Last local day a reminder went out, and the highest budget level already announced ("2026-12:1").
ALTER TABLE users ADD COLUMN reminded_on TEXT;
ALTER TABLE users ADD COLUMN budget_notified TEXT;
