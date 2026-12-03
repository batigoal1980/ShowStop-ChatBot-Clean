-- Add user_comments column to t_trend_spotter_library table
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS user_comments TEXT;
