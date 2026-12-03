-- Migration: add-trend-scan-results
-- Creates the table that stores daily trend scan results pushed from the Python pipeline.

CREATE TABLE IF NOT EXISTS t_trend_scan_results (
  id               SERIAL PRIMARY KEY,
  scan_id          VARCHAR(50) UNIQUE NOT NULL,  -- e.g. "20260322_1754"
  run_date         TIMESTAMPTZ NOT NULL,
  sources          JSONB,                         -- e.g. ["csi", "keyword_search"]
  total_candidates INT,
  candidates       JSONB NOT NULL,               -- normalised array (up to 30 items)
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trend_scan_run_date
  ON t_trend_scan_results(run_date DESC);
