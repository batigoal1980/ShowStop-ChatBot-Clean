-- Line items for each Friday brief (for admin review + eval)
CREATE TABLE IF NOT EXISTS t_weekly_brief_digest_items (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  week_key VARCHAR(32) NOT NULL,
  slot_index SMALLINT NOT NULL,
  trend_id INTEGER NOT NULL,
  trend_name TEXT,
  angle TEXT,
  shots JSONB,
  caption TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, week_key, slot_index)
);

CREATE INDEX IF NOT EXISTS idx_brief_digest_items_week ON t_weekly_brief_digest_items (week_key);
CREATE INDEX IF NOT EXISTS idx_brief_digest_items_user ON t_weekly_brief_digest_items (user_id);

-- LLM eval per brief line
CREATE TABLE IF NOT EXISTS t_brief_digest_eval (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  week_key VARCHAR(32) NOT NULL,
  slot_index SMALLINT NOT NULL,
  eval_score SMALLINT NOT NULL CHECK (eval_score >= 1 AND eval_score <= 10),
  eval_rationale TEXT,
  model TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, week_key, slot_index)
);

CREATE INDEX IF NOT EXISTS idx_brief_digest_eval_week ON t_brief_digest_eval (week_key);

-- Server-side login count (incremented on successful email code login)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN users.login_count IS 'Number of successful email verification logins (not session refreshes).';
