#!/usr/bin/env node
/**
 * Run the impression-fetch logic for a single library video (Apify → snapshot + library update).
 * Usage: node scripts/fetch-one-video-impressions.js <video_id>
 * Example: node scripts/fetch-one-video-impressions.js 464
 */

require('dotenv').config();
const { Pool } = require('pg');
const { downloadVideosWithApify, getEngagementFromApifyItem } = require('./process-trend-spotter-urls.js');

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

async function run() {
  const videoId = process.argv[2];
  if (!videoId || !/^\d+$/.test(videoId)) {
    console.error('Usage: node scripts/fetch-one-video-impressions.js <video_id>');
    process.exit(1);
  }

  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();

  try {
    const lib = await client.query(
      'SELECT id, source_url FROM t_trend_spotter_library WHERE id = $1',
      [parseInt(videoId, 10)]
    );
    if (lib.rows.length === 0) {
      console.error('Video not found:', videoId);
      process.exit(1);
    }
    const url = lib.rows[0].source_url;
    if (!url || !url.trim()) {
      console.error('Video has no source_url.');
      process.exit(1);
    }

    console.log('[fetch-one-video] Video', videoId, '| URL:', url.slice(0, 60) + '...');
    console.log('[fetch-one-video] Fetching from Apify...');
    const results = await downloadVideosWithApify([url]);
    const r = results && (Array.isArray(results) ? results[0] : results);
    if (!r || !r.metadata) {
      console.error('No Apify result for this URL.');
      process.exit(1);
    }

    const { views, likes, comments, shares } = getEngagementFromApifyItem(r.metadata);
    console.log('[fetch-one-video] Latest (current) impression:', { views, likes, comments, shares });

    await client.query(`
      UPDATE t_trend_spotter_library
      SET apify_views = $1, apify_likes = $2, apify_comments = $3, apify_shares = $4, updated_at = NOW()
      WHERE id = $5
    `, [views, likes, comments, shares, videoId]);

    await client.query(`
      INSERT INTO video_impression_snapshots (video_id, snapshot_date, views, likes, comments, shares)
      VALUES ($1, $2::date, $3, $4, $5, $6)
      ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
        views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares
    `, [videoId, snapshotDate, views, likes, comments, shares]);

    // Set baseline only when missing so current (latest snapshot) can diverge and momentum shows.
    await client.query(`
      INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      ON CONFLICT (video_id) DO NOTHING
    `, [videoId, views, likes, comments, shares]);

    console.log('[fetch-one-video] Done. Snapshot date:', snapshotDate, '| current views:', views);
  } finally {
    client.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
