-- Sunday Weekly Trend Digest: email open tracking (tracking pixel)
CREATE TABLE IF NOT EXISTS t_weekly_digest_email_opens (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  first_opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  open_count INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_weekly_digest_opens_period ON t_weekly_digest_email_opens (period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_weekly_digest_opens_user ON t_weekly_digest_email_opens (user_id);

COMMENT ON TABLE t_weekly_digest_email_opens IS 'Opens counted when HTML email loads tracking pixel (images enabled). Not exact (Apple MPP, blockers).';
