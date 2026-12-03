-- Partner / sponsor banner slots for the weekly digest email (admin-configured).
CREATE TABLE IF NOT EXISTS t_weekly_digest_ad_banners (
  id SERIAL PRIMARY KEY,
  partner_name VARCHAR(255) NOT NULL DEFAULT '',
  description VARCHAR(280) NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  target_url TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weekly_digest_ad_banners_enabled_sort
  ON t_weekly_digest_ad_banners (enabled, sort_order, id);
