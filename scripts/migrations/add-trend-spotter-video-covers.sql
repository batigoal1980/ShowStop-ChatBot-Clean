-- Cover (thumbnail) URLs for IG/TT videos. Join to t_trend_spotter_library on source_url.
-- Used for existing library videos and new uploads; t_trend_spotter_library is unchanged.
CREATE TABLE IF NOT EXISTS t_trend_spotter_video_covers (
  source_url TEXT NOT NULL PRIMARY KEY,
  cover_url TEXT NOT NULL,
  cover_s3_url TEXT,
  platform VARCHAR(50),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trend_spotter_video_covers_platform
  ON t_trend_spotter_video_covers(platform);

COMMENT ON TABLE t_trend_spotter_video_covers IS 'Thumbnail (cover) image URL per video; join to t_trend_spotter_library on source_url';
