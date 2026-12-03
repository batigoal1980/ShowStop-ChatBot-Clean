-- Add is_admin column to user_sessions table
-- This allows tracking admin status per session for the admin code "800616"

ALTER TABLE user_sessions
ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;

-- Create index for faster admin lookups
CREATE INDEX IF NOT EXISTS idx_user_sessions_is_admin ON user_sessions(is_admin);

