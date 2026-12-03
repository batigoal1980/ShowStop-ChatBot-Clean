-- Trend momentum: daily (current - previous) / previous * 100, computed at midnight PST
CREATE TABLE IF NOT EXISTS trend_momentum_daily (
  id SERIAL PRIMARY KEY,
  trend_id INTEGER NOT NULL REFERENCES t_trend_spotter_templates(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  total_views BIGINT DEFAULT 0,
  total_views_prev BIGINT DEFAULT 0,
  momentum_pct NUMERIC(12,2),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(trend_id, snapshot_date)
);
CREATE INDEX IF NOT EXISTS idx_trend_momentum_daily_trend_id ON trend_momentum_daily(trend_id);
CREATE INDEX IF NOT EXISTS idx_trend_momentum_daily_date ON trend_momentum_daily(snapshot_date);

-- Brand top 10 videos per day (for Example Brand etc.): store each video's play_count
CREATE TABLE IF NOT EXISTS brand_video_daily (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform VARCHAR(50) NOT NULL,
  snapshot_date DATE NOT NULL,
  video_identifier TEXT,
  play_count BIGINT DEFAULT 0,
  likes BIGINT DEFAULT 0,
  position INTEGER NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(brand_id, platform, snapshot_date, position)
);
CREATE INDEX IF NOT EXISTS idx_brand_video_daily_brand_date ON brand_video_daily(brand_id, snapshot_date);
