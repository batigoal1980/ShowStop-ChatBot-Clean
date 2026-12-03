-- How the brief was created: trend AI generate, single-video AI generate, or manual on board
ALTER TABLE t_content_board_briefs ADD COLUMN IF NOT EXISTS creation_source VARCHAR(32);

COMMENT ON COLUMN t_content_board_briefs.creation_source IS 'trend_generate | video_generate | manual_board';

CREATE INDEX IF NOT EXISTS idx_content_board_briefs_creation_source ON t_content_board_briefs (creation_source);
