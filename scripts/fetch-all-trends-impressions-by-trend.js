#!/usr/bin/env node
/**
 * Update all trend videos' latest impressions: fetch from Apify per trend, update library
 * (apify_views, apify_likes, apify_comments, apify_shares, apify_metadata) and today's snapshot.
 * Baseline is only set when missing (DO NOTHING). One trend at a time to avoid empty Apify results.
 * Usage: node scripts/fetch-all-trends-impressions-by-trend.js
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

async function fetchOneTrend(client, trendId, trendName, snapshotDate) {
  const { rows } = await client.query(
    `SELECT DISTINCT l.id AS video_id, l.source_url
     FROM t_video_trends vt
     JOIN t_trend_spotter_library l ON vt.video_id = l.id
     WHERE vt.trend_id = $1 AND l.source_url IS NOT NULL AND l.source_url != ''`,
    [trendId]
  );

  if (rows.length === 0) return { updated: 0, snapshots: 0 };

  const urlToVideoIds = new Map();
  rows.forEach((r) => {
    const url = r.source_url;
    if (!urlToVideoIds.has(url)) urlToVideoIds.set(url, []);
    urlToVideoIds.get(url).push(r.video_id);
  });
  const uniqueUrls = [...urlToVideoIds.keys()];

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
  return { updated, snapshots };
}

async function run() {
  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();

  try {
    const trendsRes = await client.query(`
      SELECT DISTINCT t.id, t.trend_name
      FROM t_trend_spotter_templates t
      JOIN t_video_trends vt ON vt.trend_id = t.id
      JOIN t_trend_spotter_library l ON l.id = vt.video_id
      WHERE l.source_url IS NOT NULL AND l.source_url != ''
      ORDER BY t.id
    `);

    if (trendsRes.rows.length === 0) {
      console.log('[fetch-by-trend] No trends with videos that have source_url.');
      return;
    }

    console.log('[fetch-by-trend] Snapshot date (PST):', snapshotDate);
    console.log('[fetch-by-trend] Processing', trendsRes.rows.length, 'trend(s), one trend at a time...\n');

    let totalUpdated = 0;
    let totalSnapshots = 0;
    for (let i = 0; i < trendsRes.rows.length; i++) {
      const { id: trendId, trend_name: trendName } = trendsRes.rows[i];
      process.stdout.write(`[${i + 1}/${trendsRes.rows.length}] Trend ${trendId} (${(trendName || '').slice(0, 40)}...) ... `);
      const { updated, snapshots } = await fetchOneTrend(client, trendId, trendName, snapshotDate);
      totalUpdated += updated;
      totalSnapshots += snapshots;
      console.log(`updated ${updated} library, ${snapshots} snapshots`);
    }

    console.log('\n[fetch-by-trend] Done. Total: updated', totalUpdated, 'library rows, wrote', totalSnapshots, 'snapshot rows.');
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
