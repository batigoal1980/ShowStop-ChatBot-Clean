#!/usr/bin/env node
/**
 * One-off: fix inflated baseline for video 358 (marcellis.dubai in This or That Challenge).
 * Sets video_baseline_impressions.views to match library apify_views so trend baseline is correct.
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

async function run() {
  const client = await pool.connect();
  const videoId = 358;
  try {
    const lib = await client.query(
      'SELECT id, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE id = $1',
      [videoId]
    );
    if (lib.rows.length === 0) {
      console.error('Video not found:', videoId);
      process.exit(1);
    }
    const r = lib.rows[0];
    const views = parseInt(r.apify_views, 10) || 0;
    const likes = parseInt(r.apify_likes, 10) || 0;
    const comments = parseInt(r.apify_comments, 10) || 0;
    const shares = parseInt(r.apify_shares, 10) || 0;

    await client.query(`
      UPDATE video_baseline_impressions SET views = $1, likes = $2, comments = $3, shares = $4, recorded_at = NOW() WHERE video_id = $5
    `, [views, likes, comments, shares, videoId]);

    console.log('[fix-baseline] Video', videoId, 'baseline set to apify_views:', views);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
