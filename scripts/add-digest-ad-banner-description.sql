-- Optional short copy under partner banner image in weekly digest email (max 280 chars in app).
ALTER TABLE t_weekly_digest_ad_banners
  ADD COLUMN IF NOT EXISTS description VARCHAR(280) NOT NULL DEFAULT '';
