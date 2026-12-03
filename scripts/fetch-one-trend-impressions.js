#!/usr/bin/env node
/**
 * Update one trend's videos: fetch from Apify, update library (views, likes, comments, shares, apify_metadata)
 * and today's snapshot. Baseline DO NOTHING.
 * Usage: node scripts/fetch-one-trend-impressions.js <trend_id>
 * Example: node scripts/fetch-one-trend-impressions.js 92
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
  const trendId = process.argv[2];
  if (!trendId || !/^\d+$/.test(trendId)) {
    console.error('Usage: node scripts/fetch-one-trend-impressions.js <trend_id>');
    process.exit(1);
  }

  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();

  try {
    const trendRes = await client.query(
      'SELECT id, trend_name FROM t_trend_spotter_templates WHERE id = $1',
      [parseInt(trendId, 10)]
    );
    if (trendRes.rows.length === 0) {
      console.error('Trend not found:', trendId);
      process.exit(1);
    }
    console.log('[fetch-one-trend] Trend:', trendRes.rows[0].id, trendRes.rows[0].trend_name);
    console.log('[fetch-one-trend] Snapshot date (PST):', snapshotDate);

    const { rows } = await client.query(
      `SELECT DISTINCT l.id AS video_id, l.source_url
       FROM t_video_trends vt
       JOIN t_trend_spotter_library l ON vt.video_id = l.id
       WHERE vt.trend_id = $1 AND l.source_url IS NOT NULL AND l.source_url != ''`,
      [trendId]
    );

    if (rows.length === 0) {
      console.log('[fetch-one-trend] No videos with source_url in this trend.');
      return;
    }

    const urlToVideoIds = new Map();
    rows.forEach((r) => {
      const url = r.source_url;
      if (!urlToVideoIds.has(url)) urlToVideoIds.set(url, []);
      urlToVideoIds.get(url).push(r.video_id);
    });
    const uniqueUrls = [...urlToVideoIds.keys()];
    console.log('[fetch-one-trend] Fetching Apify for', uniqueUrls.length, 'URL(s)...');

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

        await client.query(`
          INSERT INTO video_baseline_impressions (video_id, views, likes, comments, shares, recorded_at)
          VALUES ($1, $2, $3, $4, $5, NOW())
          ON CONFLICT (video_id) DO NOTHING
        `, [videoId, views, likes, comments, shares]);
      }
    }

    console.log('[fetch-one-trend] Done. Updated', updated, 'library rows, wrote', snapshots, 'snapshot rows.');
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
