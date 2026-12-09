-- "Did you forget to record something?" after leaving a banking or wallet app (iOS Shortcuts automation).
ALTER TABLE users ADD COLUMN nudges INTEGER NOT NULL DEFAULT 1;   -- the person can pause it without deleting the automation
ALTER TABLE users ADD COLUMN nudge_called_at INTEGER;             -- last time the automation called in, shown in the guide
ALTER TABLE users ADD COLUMN nudged_at INTEGER;                   -- last notification actually sent
