#!/usr/bin/env node
/**
 * Refresh current snapshot (video_impression_snapshots) and library metrics for all
 * library videos by fetching from Apify. Does NOT update t_trend_spotter_videos or
 * video_baseline_impressions.
 * Usage: node scripts/update-all-current-snapshots-from-apify.js
 */

require('dotenv').config();
const { Pool } = require('pg');
const { downloadVideosWithApify, getEngagementFromApifyItem } = require('./process-trend-spotter-urls.js');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const BATCH_SIZE = 25;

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

  try {
    const { rows } = await client.query(
      `SELECT id AS video_id, source_url FROM t_trend_spotter_library WHERE source_url IS NOT NULL AND source_url != ''`
    );
    if (rows.length === 0) {
      console.log('[update-snapshots] No library videos with source_url.');
      return;
    }

    const urlToVideoIds = new Map();
    rows.forEach((r) => {
      const url = r.source_url;
      if (!urlToVideoIds.has(url)) urlToVideoIds.set(url, []);
      urlToVideoIds.get(url).push(r.video_id);
    });
    const uniqueUrls = [...urlToVideoIds.keys()];
    console.log('[update-snapshots] Snapshot date (PST):', snapshotDate);
    console.log('[update-snapshots] Total library videos:', rows.length, '| Unique URLs:', uniqueUrls.length);

    let totalSnapshots = 0;
    let totalLibrary = 0;

    for (let i = 0; i < uniqueUrls.length; i += BATCH_SIZE) {
      const batch = uniqueUrls.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(uniqueUrls.length / BATCH_SIZE);
      process.stdout.write(`[${batchNum}/${totalBatches}] Fetching ${batch.length} URLs... `);

      const results = await downloadVideosWithApify(batch);
      let batchSnapshots = 0;
      let batchLibrary = 0;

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
          batchLibrary++;

          await client.query(`
            INSERT INTO video_impression_snapshots (video_id, snapshot_date, views, likes, comments, shares)
            VALUES ($1, $2::date, $3, $4, $5, $6)
            ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
              views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares
          `, [videoId, snapshotDate, views, likes, comments, shares]);
          batchSnapshots++;
        }
      }

      totalSnapshots += batchSnapshots;
      totalLibrary += batchLibrary;
      console.log(`${batchSnapshots} snapshots, ${batchLibrary} library rows`);
    }

    console.log('\n[update-snapshots] Done. Total:', totalSnapshots, 'snapshot rows,', totalLibrary, 'library rows updated. t_trend_spotter_videos and baseline unchanged.');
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
