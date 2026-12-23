-- Whether photos may be read by the AI model (Workers AI). Each person can turn it off in Profile.
ALTER TABLE users ADD COLUMN ai_scan INTEGER NOT NULL DEFAULT 1;
