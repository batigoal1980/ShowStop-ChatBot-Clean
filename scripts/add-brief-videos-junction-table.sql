-- Create junction table for brief-video relationships
-- This allows briefs to reference videos from the library even if they're not attached to a trend

CREATE TABLE IF NOT EXISTS t_brief_videos (
    id SERIAL PRIMARY KEY,
    brief_id INTEGER NOT NULL REFERENCES t_content_board_briefs(id) ON DELETE CASCADE,
    video_id INTEGER NOT NULL REFERENCES t_trend_spotter_library(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(brief_id, video_id)
);

-- Create indexes for efficient queries
CREATE INDEX IF NOT EXISTS idx_brief_videos_brief_id ON t_brief_videos(brief_id);
CREATE INDEX IF NOT EXISTS idx_brief_videos_video_id ON t_brief_videos(video_id);
