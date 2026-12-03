-- Weekly personalized brief digest (Fridays): opt-out flag, send log, feedback
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS weekly_brief_digest_subscribed BOOLEAN DEFAULT TRUE;

COMMENT ON COLUMN users.weekly_brief_digest_subscribed IS 'When true, user receives Friday personalized trend briefs (requires complete brand settings).';

CREATE INDEX IF NOT EXISTS idx_users_weekly_brief_digest_subscribed
  ON users (weekly_brief_digest_subscribed)
  WHERE weekly_brief_digest_subscribed = TRUE;

CREATE TABLE IF NOT EXISTS t_weekly_brief_digest_sends (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  week_key VARCHAR(32) NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  trend_ids INTEGER[] NOT NULL DEFAULT '{}',
  UNIQUE (user_id, week_key)
);

CREATE INDEX IF NOT EXISTS idx_weekly_brief_digest_sends_week ON t_weekly_brief_digest_sends (week_key);

CREATE TABLE IF NOT EXISTS t_brief_digest_feedback (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  week_key VARCHAR(32) NOT NULL,
  trend_id INTEGER NOT NULL,
  slot_index SMALLINT NOT NULL,
  rating SMALLINT CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  feedback_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, week_key, slot_index)
);

CREATE INDEX IF NOT EXISTS idx_brief_digest_feedback_user_week ON t_brief_digest_feedback (user_id, week_key);
