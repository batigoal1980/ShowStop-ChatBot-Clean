-- Add is_hidden field to track items that were created but hidden due to paywall
-- These items will be shown once the user makes a payment

-- Add is_hidden to video library table
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Add is_hidden to content board briefs (ideas) table
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_is_hidden ON t_trend_spotter_library(user_id, is_hidden);
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_is_hidden ON t_content_board_briefs(user_id, is_hidden);

