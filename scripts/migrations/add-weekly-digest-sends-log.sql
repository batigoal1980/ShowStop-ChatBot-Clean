-- Log each Sunday Weekly Trend Digest send (for CRM open-rate vs sends)
CREATE TABLE IF NOT EXISTS t_weekly_digest_sends (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 1,
  first_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_weekly_digest_sends_period ON t_weekly_digest_sends (period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_weekly_digest_sends_user ON t_weekly_digest_sends (user_id);

COMMENT ON TABLE t_weekly_digest_sends IS 'Sunday digest emails logged per user per digest content period; send_count increments on resend.';
