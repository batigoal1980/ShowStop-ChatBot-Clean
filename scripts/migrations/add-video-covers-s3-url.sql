-- Add S3 URL column for cover images (downloaded and stored in S3 for future reference).
ALTER TABLE t_trend_spotter_video_covers
  ADD COLUMN IF NOT EXISTS cover_s3_url TEXT;

COMMENT ON COLUMN t_trend_spotter_video_covers.cover_s3_url IS 'S3 URL of thumbnail image after download from original cover_url';
