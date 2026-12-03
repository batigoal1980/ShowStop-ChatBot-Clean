-- Add Apify metadata columns to t_trend_spotter_videos table
ALTER TABLE t_trend_spotter_videos
ADD COLUMN IF NOT EXISTS apify_hashtags TEXT[], -- Array of hashtags from Apify
ADD COLUMN IF NOT EXISTS apify_caption TEXT, -- Caption/text from Apify
ADD COLUMN IF NOT EXISTS apify_music_name TEXT, -- Music/sound name from Apify
ADD COLUMN IF NOT EXISTS apify_music_author TEXT, -- Music/sound author from Apify
ADD COLUMN IF NOT EXISTS apify_author_username TEXT, -- Video author username
ADD COLUMN IF NOT EXISTS apify_likes INTEGER DEFAULT 0, -- Like count
ADD COLUMN IF NOT EXISTS apify_comments INTEGER DEFAULT 0, -- Comment count
ADD COLUMN IF NOT EXISTS apify_shares INTEGER DEFAULT 0, -- Share count
ADD COLUMN IF NOT EXISTS apify_views INTEGER DEFAULT 0, -- View count
ADD COLUMN IF NOT EXISTS apify_metadata JSONB; -- Full Apify metadata as JSON for flexibility

