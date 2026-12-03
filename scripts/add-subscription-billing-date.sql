-- Add subscription billing date field for grace period tracking
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS next_billing_date DATE;

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_users_next_billing_date ON users(next_billing_date);

-- Add comment
COMMENT ON COLUMN users.next_billing_date IS 'Next billing date for subscription. Used for grace period after cancellation.';




