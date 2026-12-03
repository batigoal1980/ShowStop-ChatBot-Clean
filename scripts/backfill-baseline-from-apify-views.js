#!/usr/bin/env node
/**
 * One-time backfill: set each video's baseline (video_baseline_impressions) from library apify_views.
 * Usage: node scripts/backfill-baseline-from-apify-views.js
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
    const r = await client.query(`
      INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
      SELECT l.id,
             COALESCE(l.apify_views::bigint, (l.apify_metadata->>'playCount')::bigint, (l.apify_metadata->>'videoPlayCount')::bigint, (l.apify_metadata->>'views')::bigint, 0),
             COALESCE(l.apify_likes::bigint, (l.apify_metadata->>'diggCount')::bigint, (l.apify_metadata->>'likeCount')::bigint, (l.apify_metadata->>'likes')::bigint, 0),
             COALESCE(l.apify_comments::bigint, (l.apify_metadata->>'commentCount')::bigint, (l.apify_metadata->>'comments')::bigint, 0),
             COALESCE(l.apify_shares::bigint, (l.apify_metadata->>'shareCount')::bigint, (l.apify_metadata->>'shares')::bigint, 0),
             NOW()
      FROM t_trend_spotter_library l
      ON CONFLICT (video_id) DO UPDATE SET
        views = EXCLUDED.views,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        shares = EXCLUDED.shares,
        recorded_at = EXCLUDED.recorded_at
    `);
    const count = r.rowCount ?? 0;
    console.log('[backfill-baseline] Done. Updated baseline from apify_views for', count, 'videos.');
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
