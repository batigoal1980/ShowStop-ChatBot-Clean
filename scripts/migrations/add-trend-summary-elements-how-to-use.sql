-- Add trend_summary, trend_elements, how_to_use for new trend schema (March 2026 MASTER DOC).
-- trend_summary: max 2 sentences, directive pattern description.
-- trend_elements: array of tags for filter/search (e.g. trending sound, single shot, format).
-- how_to_use: 1 sentence for brands to translate trend into an idea.

ALTER TABLE t_trend_spotter_templates
  ADD COLUMN IF NOT EXISTS trend_summary TEXT,
  ADD COLUMN IF NOT EXISTS trend_elements JSONB,
  ADD COLUMN IF NOT EXISTS how_to_use TEXT;

COMMENT ON COLUMN t_trend_spotter_templates.trend_summary IS 'Short directive pattern description (max 2 sentences).';
COMMENT ON COLUMN t_trend_spotter_templates.trend_elements IS 'Array of tags: trending sound, single shot, single creator, faceless, skit, b-roll montage, green screen, dance trend, transition, filter/effect, format.';
COMMENT ON COLUMN t_trend_spotter_templates.how_to_use IS 'One sentence for brands to use the trend on their account.';
