-- Add tags column to content board briefs
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}';

-- Create index for efficient tag filtering
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_tags 
ON t_content_board_briefs USING GIN(tags);

