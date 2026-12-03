-- Add weekly digest subscription flag to users table
-- Subscribed users receive the Weekly Trend Digest every Sunday at 12p PT

ALTER TABLE users
ADD COLUMN IF NOT EXISTS weekly_digest_subscribed BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_users_weekly_digest_subscribed
ON users(weekly_digest_subscribed) WHERE weekly_digest_subscribed = TRUE;

COMMENT ON COLUMN users.weekly_digest_subscribed IS 'When true, user receives Weekly Trend Digest (last 7 days) every Sunday 12p PT.';
