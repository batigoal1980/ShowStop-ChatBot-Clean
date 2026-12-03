-- Add order field to content board briefs for reordering within columns
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 0;

-- Create index for efficient ordering queries
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_status_order 
ON t_content_board_briefs(status, display_order);

-- Update existing briefs to have sequential order based on created_at
UPDATE t_content_board_briefs
SET display_order = sub.row_num - 1
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY status ORDER BY created_at ASC) as row_num
  FROM t_content_board_briefs
) sub
WHERE t_content_board_briefs.id = sub.id;

