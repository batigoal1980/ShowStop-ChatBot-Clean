-- Add sound_link column to t_content_board_briefs table
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS sound_link TEXT;

