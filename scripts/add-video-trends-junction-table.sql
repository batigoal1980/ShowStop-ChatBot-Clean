-- Create junction table for many-to-many relationship between videos and trends
CREATE TABLE IF NOT EXISTS t_video_trends (
    id SERIAL PRIMARY KEY,
    video_id INTEGER NOT NULL REFERENCES t_trend_spotter_library(id) ON DELETE CASCADE,
    trend_id INTEGER NOT NULL REFERENCES t_trend_spotter_templates(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Ensure unique video-trend pairs
    UNIQUE(video_id, trend_id)
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_video_trends_video_id ON t_video_trends(video_id);
CREATE INDEX IF NOT EXISTS idx_video_trends_trend_id ON t_video_trends(trend_id);

-- Migrate existing trend_id assignments to the junction table
INSERT INTO t_video_trends (video_id, trend_id, created_at)
SELECT id, trend_id, created_at
FROM t_trend_spotter_library
WHERE trend_id IS NOT NULL
ON CONFLICT (video_id, trend_id) DO NOTHING;

-- Note: We keep the trend_id column in t_trend_spotter_library for backward compatibility
-- but the junction table is now the source of truth for multiple trend assignments

