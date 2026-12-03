-- Create table for storing trend spotter templates
CREATE TABLE IF NOT EXISTS t_trend_spotter_templates (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255), -- Optional: track which user created this
    trend_name VARCHAR(500) NOT NULL,
    pattern_strength VARCHAR(50), -- e.g., "High", "Medium", "Low"
    sound_tt TEXT, -- TikTok sound information
    sound_ig TEXT, -- Instagram sound information
    visual_style TEXT,
    emotional_arc TEXT,
    caption_template TEXT,
    hashtags TEXT, -- Comma-separated or JSON array
    source_urls TEXT[], -- Array of original URLs used to generate this trend
    video_count INTEGER DEFAULT 0, -- Number of videos analyzed
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create table for storing individual video analyses from trend spotter
CREATE TABLE IF NOT EXISTS t_trend_spotter_videos (
    id SERIAL PRIMARY KEY,
    template_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    platform VARCHAR(50), -- 'tiktok' or 'instagram'
    video_url TEXT, -- Downloaded video URL from Apify
    visual_description TEXT,
    text_overlay_description TEXT,
    audio_description TEXT,
    most_distinct_thing TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_trend_spotter_templates_created_at ON t_trend_spotter_templates(created_at);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_videos_template_id ON t_trend_spotter_videos(template_id);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_videos_source_url ON t_trend_spotter_videos(source_url);

