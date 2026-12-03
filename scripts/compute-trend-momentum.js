#!/usr/bin/env node
/**
 * Compute trend momentum: (current_day_views - previous_day_views) / previous_day_views * 100.
 * Run after fetch-trend-video-impressions.js at midnight PST so today's snapshots exist.
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

function getTodayPSTDate() {
  const pst = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const y = pst.getFullYear();
  const m = String(pst.getMonth() + 1).padStart(2, '0');
  const d = String(pst.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayPSTDate(todayStr) {
  const d = new Date(todayStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function run() {
  const client = await pool.connect();
  const today = getTodayPSTDate();
  const yesterday = getYesterdayPSTDate(today);
  console.log(`[compute-trend-momentum] today=${today} yesterday=${yesterday}`);

  try {
    // Single source of truth: only videos in t_trend_spotter_videos (created with the trend) count in momentum
    const { rows: trends } = await client.query(`
      WITH trend_video_ids AS (
        SELECT t.id AS trend_id, l.id AS video_id
        FROM t_trend_spotter_videos v
        JOIN t_trend_spotter_templates t ON t.id = v.template_id
        JOIN t_trend_spotter_library l ON l.user_id = t.user_id
          AND (l.source_url = v.source_url OR RTRIM(REGEXP_REPLACE(l.source_url, '\\?.*$', ''), '/') = RTRIM(REGEXP_REPLACE(v.source_url, '\\?.*$', ''), '/'))
      )
      SELECT tvi.trend_id,
        COALESCE(SUM(CASE WHEN s.snapshot_date = $1::date THEN s.views ELSE 0 END), 0) AS total_views,
        COALESCE(SUM(CASE WHEN s.snapshot_date = $2::date THEN s.views ELSE 0 END), 0) AS total_views_prev
      FROM trend_video_ids tvi
      LEFT JOIN video_impression_snapshots s ON s.video_id = tvi.video_id AND s.snapshot_date IN ($1::date, $2::date)
      GROUP BY tvi.trend_id
    `, [today, yesterday]);

    let inserted = 0;
    for (const row of trends) {
      const totalViews = Number(row.total_views) || 0;
      const totalViewsPrev = Number(row.total_views_prev) || 0;
      let momentumPct = null;
      if (totalViewsPrev > 0) {
        momentumPct = ((totalViews - totalViewsPrev) / totalViewsPrev) * 100;
      }
      await client.query(`
        INSERT INTO trend_momentum_daily (trend_id, snapshot_date, total_views, total_views_prev, momentum_pct)
        VALUES ($1, $2::date, $3, $4, $5)
        ON CONFLICT (trend_id, snapshot_date) DO UPDATE SET
          total_views = EXCLUDED.total_views,
          total_views_prev = EXCLUDED.total_views_prev,
          momentum_pct = EXCLUDED.momentum_pct
      `, [row.trend_id, today, totalViews, totalViewsPrev, momentumPct]);
      inserted++;
    }
    console.log(`[compute-trend-momentum] Upserted ${inserted} trend momentum rows.`);
  } finally {
    client.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[compute-trend-momentum] Error:', err);
    process.exit(1);
  });
