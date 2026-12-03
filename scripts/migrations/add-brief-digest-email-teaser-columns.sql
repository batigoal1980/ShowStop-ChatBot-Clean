-- Teaser email: store trend summary + short brief summary (full shots stay in JSON for admin/eval)
ALTER TABLE t_weekly_brief_digest_items
  ADD COLUMN IF NOT EXISTS trend_summary TEXT;

ALTER TABLE t_weekly_brief_digest_items
  ADD COLUMN IF NOT EXISTS brief_summary TEXT;
