-- Update trend spotter schema for new prototype requirements

-- Add status field to templates (pending, approved, rejected, draft)
ALTER TABLE t_trend_spotter_templates
ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'draft'));

-- Add new trend structure fields
ALTER TABLE t_trend_spotter_templates
ADD COLUMN IF NOT EXISTS hook JSONB, -- {visual, text_overlay, sound}
ADD COLUMN IF NOT EXISTS trend_type VARCHAR(50), -- 'sound', 'format', 'filter', 'transition'
ADD COLUMN IF NOT EXISTS trend_anchor JSONB, -- {type, sound, filters, format, technique}
ADD COLUMN IF NOT EXISTS template JSONB, -- {visual, text_overlay, sound}
ADD COLUMN IF NOT EXISTS optimization_cues JSONB, -- {suggestedCaptions, keyHashtags}
ADD COLUMN IF NOT EXISTS why_it_works TEXT,
ADD COLUMN IF NOT EXISTS difficulty_to_create JSONB; -- {score, requirements}

-- Create table for video library (saved videos before trend submission)
CREATE TABLE IF NOT EXISTS t_trend_spotter_library (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,
    source_url TEXT NOT NULL,
    platform VARCHAR(50), -- 'tiktok' or 'instagram'
    video_url TEXT, -- Downloaded video URL from Apify
    visual_description TEXT,
    text_overlay_description TEXT,
    audio_description TEXT,
    most_distinct_thing TEXT,
    -- Apify metadata
    apify_hashtags TEXT[],
    apify_caption TEXT,
    apify_music_name TEXT,
    apify_music_author TEXT,
    apify_author_username TEXT,
    apify_likes INTEGER DEFAULT 0,
    apify_comments INTEGER DEFAULT 0,
    apify_shares INTEGER DEFAULT 0,
    apify_views INTEGER DEFAULT 0,
    apify_posted_date TIMESTAMP WITH TIME ZONE, -- Date video was posted (from Apify)
    apify_metadata JSONB,
    -- User-assigned metadata
    trend_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE SET NULL,
    user_tags TEXT[], -- User-defined tags
    -- Metadata
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Ensure unique URLs per user
    UNIQUE(user_id, source_url)
);

-- Create table for content board briefs
CREATE TABLE IF NOT EXISTS t_content_board_briefs (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,
    trend_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE SET NULL,
    angle TEXT NOT NULL, -- The concept/angle
    shots TEXT[], -- Array of shot descriptions
    caption TEXT,
    notes TEXT, -- Production notes
    status VARCHAR(50) DEFAULT 'ideas' CHECK (status IN ('ideas', 'inProgress', 'readyToPost', 'posted')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create table for brief collaborators
CREATE TABLE IF NOT EXISTS t_brief_collaborators (
    id SERIAL PRIMARY KEY,
    brief_id INTEGER NOT NULL REFERENCES t_content_board_briefs(id) ON DELETE CASCADE,
    user_id VARCHAR(255) NOT NULL,
    permission VARCHAR(50) NOT NULL CHECK (permission IN ('view', 'comment', 'edit')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Ensure unique user per brief
    UNIQUE(brief_id, user_id)
);

-- Create table for brief comments
CREATE TABLE IF NOT EXISTS t_brief_comments (
    id SERIAL PRIMARY KEY,
    brief_id INTEGER NOT NULL REFERENCES t_content_board_briefs(id) ON DELETE CASCADE,
    user_id VARCHAR(255) NOT NULL,
    user_name VARCHAR(255),
    comment_text TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Add missing columns to existing t_trend_spotter_library table (if it already exists)
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS apify_posted_date TIMESTAMP WITH TIME ZONE;

ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS trend_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE SET NULL;

ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS user_tags TEXT[] DEFAULT '{}';

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_trend_spotter_templates_status ON t_trend_spotter_templates(status);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_user_id ON t_trend_spotter_library(user_id);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_created_at ON t_trend_spotter_library(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_trend_id ON t_trend_spotter_library(trend_id);
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_user_id ON t_content_board_briefs(user_id);
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_trend_id ON t_content_board_briefs(trend_id);
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_status ON t_content_board_briefs(status);
CREATE INDEX IF NOT EXISTS idx_brief_collaborators_brief_id ON t_brief_collaborators(brief_id);
CREATE INDEX IF NOT EXISTS idx_brief_collaborators_user_id ON t_brief_collaborators(user_id);
CREATE INDEX IF NOT EXISTS idx_brief_comments_brief_id ON t_brief_comments(brief_id);

