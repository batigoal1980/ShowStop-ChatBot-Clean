-- Add user preferences columns to users table
-- Stores tour completion and welcome modal status

ALTER TABLE users 
ADD COLUMN IF NOT EXISTS tour_completed BOOLEAN DEFAULT FALSE;

ALTER TABLE users 
ADD COLUMN IF NOT EXISTS welcome_modal_shown BOOLEAN DEFAULT FALSE;

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_users_tour_completed ON users(tour_completed);
CREATE INDEX IF NOT EXISTS idx_users_welcome_modal_shown ON users(welcome_modal_shown);
