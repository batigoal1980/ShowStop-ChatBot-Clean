#!/usr/bin/env node
/**
 * One-time backfill: set each video's baseline (video_baseline_impressions) from
 * t_trend_spotter_videos (apify_views at trend creation). Matches library rows by
 * source_url + template user_id; one row per library video (earliest trend wins).
 * Usage: node scripts/backfill-baseline-from-trend-spotter-videos.js
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

async function run() {
  const client = await pool.connect();
  try {
    // Match t_trend_spotter_videos to library by (template user_id, source_url).
    // Same library video can be in multiple trends; use DISTINCT ON (l.id) with ORDER BY template_id
    // so we pick one row per library video (earliest trend's metrics).
    const r = await client.query(`
      WITH vid_baseline AS (
        SELECT DISTINCT ON (l.id)
          l.id AS video_id,
          COALESCE(v.apify_views::bigint, 0) AS views,
          COALESCE(v.apify_likes::bigint, 0) AS likes,
          COALESCE(v.apify_comments::bigint, 0) AS comments,
          COALESCE(v.apify_shares::bigint, 0) AS shares
        FROM t_trend_spotter_videos v
        JOIN t_trend_spotter_templates t ON t.id = v.template_id
        JOIN t_trend_spotter_library l ON l.user_id = t.user_id
          AND (l.source_url = v.source_url
               OR RTRIM(REGEXP_REPLACE(l.source_url, '\\?.*$', ''), '/') = RTRIM(REGEXP_REPLACE(v.source_url, '\\?.*$', ''), '/'))
        ORDER BY l.id, v.template_id
      )
      INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
      SELECT video_id, views, likes, comments, shares, NOW()
      FROM vid_baseline
      ON CONFLICT (video_id) DO UPDATE SET
        views = EXCLUDED.views,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        shares = EXCLUDED.shares,
        recorded_at = NOW()
    `);
    const count = r.rowCount ?? 0;
    console.log('[backfill-baseline-from-trend-videos] Done. Updated baseline from t_trend_spotter_videos for', count, 'video(s).');
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
