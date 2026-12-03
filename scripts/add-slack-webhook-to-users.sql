-- Add Slack webhook URL column to users table
-- Stores per-user Slack webhook URLs for OAuth-based installations

ALTER TABLE users 
ADD COLUMN IF NOT EXISTS slack_webhook_url TEXT;

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_users_slack_webhook_url ON users(slack_webhook_url) WHERE slack_webhook_url IS NOT NULL;

-- Add comment
COMMENT ON COLUMN users.slack_webhook_url IS 'Slack webhook URL for this user. Set via OAuth installation flow.';
