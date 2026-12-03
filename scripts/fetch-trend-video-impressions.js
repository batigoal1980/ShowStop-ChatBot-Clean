#!/usr/bin/env node
/**
 * Fetch latest impressions for all trend videos from Apify and store daily snapshots.
 * Run at midnight PST (e.g. cron: 0 8 * * * for UTC, or use Railway cron with TZ=America/Los_Angeles 0 0 * * *).
 */

require('dotenv').config();
const { Pool } = require('pg');
const path = require('path');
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
  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();
  console.log(`[fetch-trend-video-impressions] Snapshot date (PST): ${snapshotDate}`);

  try {
    const { rows } = await client.query(`
      SELECT DISTINCT l.id AS video_id, l.source_url
      FROM t_video_trends vt
      JOIN t_trend_spotter_library l ON vt.video_id = l.id
      WHERE l.source_url IS NOT NULL AND l.source_url != ''
    `);

    if (rows.length === 0) {
      console.log('[fetch-trend-video-impressions] No trend videos found.');
      return;
    }

    const urlToVideoIds = new Map();
    rows.forEach((r) => {
      const url = r.source_url;
      if (!urlToVideoIds.has(url)) urlToVideoIds.set(url, []);
      urlToVideoIds.get(url).push(r.video_id);
    });
    const uniqueUrls = [...urlToVideoIds.keys()];
    console.log(`[fetch-trend-video-impressions] Fetching Apify data for ${uniqueUrls.length} unique URLs (${rows.length} trend-video links).`);

    const results = await downloadVideosWithApify(uniqueUrls);

    let updated = 0;
    let snapshots = 0;
    for (const r of results) {
      if (!r || !r.sourceUrl) continue;
      const videoIds = urlToVideoIds.get(r.sourceUrl);
      if (!videoIds?.length) continue;
      const meta = r.metadata || {};
      const { views, likes, comments, shares } = getEngagementFromApifyItem(meta);
      const authorUsername = meta.authorMeta?.uniqueId || meta.authorMeta?.name || meta.author?.username || meta.username || null;
      const videoUrl = meta.videoUrl || meta.video_url || meta.mediaUrls?.[0] || meta.webVideoUrl || null;

      for (const videoId of videoIds) {
        await client.query(`
          UPDATE t_trend_spotter_library
          SET apify_views = $1, apify_likes = $2, apify_comments = $3, apify_shares = $4, apify_metadata = $5, apify_author_username = COALESCE($6, apify_author_username), video_url = COALESCE($7, video_url), updated_at = NOW()
          WHERE id = $8
        `, [views, likes, comments, shares, JSON.stringify(meta), authorUsername, videoUrl, videoId]);
        updated++;

        await client.query(`
          INSERT INTO video_impression_snapshots (video_id, snapshot_date, views, likes, comments, shares)
          VALUES ($1, $2::date, $3, $4, $5, $6)
          ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
            views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares
        `, [videoId, snapshotDate, views, likes, comments, shares]);
        snapshots++;

        // Set baseline only when missing (first time). So current = latest snapshot can diverge and momentum shows.
        await client.query(`
          INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
          VALUES ($1, $2, $3, $4, $5, NOW())
          ON CONFLICT (video_id) DO NOTHING
        `, [videoId, views, likes, comments, shares]);
      }
    }

    console.log(`[fetch-trend-video-impressions] Updated ${updated} library rows, wrote ${snapshots} snapshot rows for ${snapshotDate}.`);
  } finally {
    client.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[fetch-trend-video-impressions] Error:', err);
    process.exit(1);
  });
