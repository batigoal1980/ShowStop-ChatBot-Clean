-- Baseline = impressions when the video was first added to the portal (creation metric).
-- One row per video, filled when saveVideoToLibrary runs (ON CONFLICT DO NOTHING so first add wins).
CREATE TABLE IF NOT EXISTS video_baseline_impressions (
  video_id INTEGER NOT NULL PRIMARY KEY REFERENCES t_trend_spotter_library(id) ON DELETE CASCADE,
  views BIGINT DEFAULT 0,
  likes BIGINT DEFAULT 0,
  comments BIGINT DEFAULT 0,
  shares BIGINT DEFAULT 0,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Backfill: for videos that already have snapshot history but no baseline, set baseline = earliest snapshot
INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
SELECT s.video_id, s.views, s.likes, s.comments, s.shares, (s.snapshot_date || ' 00:00:00')::timestamp
FROM video_impression_snapshots s
WHERE s.snapshot_date = (SELECT MIN(s2.snapshot_date) FROM video_impression_snapshots s2 WHERE s2.video_id = s.video_id)
ON CONFLICT (video_id) DO NOTHING;
