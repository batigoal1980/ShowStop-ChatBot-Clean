-- Video impression snapshots: one row per video per day (for trend impression evolution)
CREATE TABLE IF NOT EXISTS video_impression_snapshots (
  id SERIAL PRIMARY KEY,
  video_id INTEGER NOT NULL REFERENCES t_trend_spotter_library(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  views BIGINT DEFAULT 0,
  likes BIGINT DEFAULT 0,
  comments BIGINT DEFAULT 0,
  shares BIGINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(video_id, snapshot_date)
);
CREATE INDEX IF NOT EXISTS idx_video_impression_snapshots_video_id ON video_impression_snapshots(video_id);
CREATE INDEX IF NOT EXISTS idx_video_impression_snapshots_date ON video_impression_snapshots(snapshot_date);

-- Brands: track social accounts (e.g. Example Brand)
CREATE TABLE IF NOT EXISTS brands (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  tiktok_handle VARCHAR(255),
  instagram_handle VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Brand daily impressions: total video impressions per platform per day
CREATE TABLE IF NOT EXISTS brand_impression_daily (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform VARCHAR(50) NOT NULL,
  snapshot_date DATE NOT NULL,
  total_views BIGINT DEFAULT 0,
  total_likes BIGINT DEFAULT 0,
  video_count INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(brand_id, platform, snapshot_date)
);
CREATE INDEX IF NOT EXISTS idx_brand_impression_daily_brand_id ON brand_impression_daily(brand_id);
CREATE INDEX IF NOT EXISTS idx_brand_impression_daily_date ON brand_impression_daily(snapshot_date);

-- Seed Example Brand as example brand
INSERT INTO brands (name, tiktok_handle, instagram_handle)
VALUES ('Example Brand', 'examplebrand', 'examplebrand')
ON CONFLICT (name) DO NOTHING;
