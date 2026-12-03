-- Add onboarding_stage to users table (1-6: current stage or 6 = all complete). Persists across devices.
ALTER TABLE users
ADD COLUMN IF NOT EXISTS onboarding_stage INTEGER NOT NULL DEFAULT 1;

COMMENT ON COLUMN users.onboarding_stage IS 'Trend Spotter onboarding: 1-5 = current stage, 6 = all 5 stages complete';
