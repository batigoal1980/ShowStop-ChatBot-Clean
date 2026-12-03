-- Add first_paid_at to users (when they first became paying)
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_paid_at TIMESTAMP;

-- Track which transactional emails we've sent so we don't double-send
CREATE TABLE IF NOT EXISTS transactional_email_sent (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_type VARCHAR(64) NOT NULL,
  sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, email_type)
);

CREATE INDEX IF NOT EXISTS idx_transactional_email_sent_user_type
  ON transactional_email_sent (user_id, email_type);
