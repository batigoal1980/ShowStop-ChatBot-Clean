#!/usr/bin/env node
/**
 * Debug script: compare entry (baseline) vs current impressions for each video in one trend.
 * Usage: node scripts/debug-trend-video-impressions.js <trend_id> [video_id]
 * Example: node scripts/debug-trend-video-impressions.js 80
 *          node scripts/debug-trend-video-impressions.js 80 411   (verbose raw DB for video 411)
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

function fromMetadata(meta, key) {
  if (!meta || typeof meta !== 'object') return null;
  const v = meta[key];
  if (v != null && !Number.isNaN(Number(v))) return parseInt(String(v), 10);
  return null;
}

function libraryViews(row) {
  const meta = row.apify_metadata;
  const views =
    fromMetadata(meta, 'playCount') ??
    fromMetadata(meta, 'videoPlayCount') ??
    fromMetadata(meta, 'videoViewCount') ??
    fromMetadata(meta, 'viewCount') ??
    fromMetadata(meta, 'views') ??
    fromMetadata(meta, 'view_count') ??
    fromMetadata(meta, 'views_count') ??
    fromMetadata(meta, 'video_view_count') ??
    (row.apify_views != null ? parseInt(row.apify_views, 10) : null);
  return views;
}

/** Entry (baseline): same as server — video_baseline_impressions.views first, else library metadata. */
function getEntry(vid, baselineViewsMap, libraryRow) {
  const fromTable = baselineViewsMap.get(vid);
  if (fromTable != null && fromTable !== undefined) return { value: Number(fromTable), source: 'video_baseline_impressions' };
  const fromLib = libraryViews(libraryRow);
  if (fromLib != null) return { value: fromLib, source: 'library (apify_metadata/apify_views)' };
  return { value: 0, source: 'fallback 0' };
}

/** Current: same as server — latest snapshot first, else l.apify_views. */
function getCurrent(vid, currentByVideo, libraryRow) {
  const cur = currentByVideo.get(vid);
  if (cur) return { value: cur.views, source: `video_impression_snapshots (${cur.date})` };
  const apify = libraryRow.apify_views != null ? parseInt(libraryRow.apify_views, 10) : null;
  if (apify != null) return { value: apify, source: 'library.apify_views' };
  const fromLib = libraryViews(libraryRow);
  if (fromLib != null) return { value: fromLib, source: 'library (apify_metadata)' };
  return { value: 0, source: 'fallback 0' };
}

async function main() {
  const trendId = process.argv[2];
  const verboseVideoId = process.argv[3] ? parseInt(process.argv[3], 10) : null;
  if (!trendId || !/^\d+$/.test(trendId)) {
    console.error('Usage: node scripts/debug-trend-video-impressions.js <trend_id> [video_id]');
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    const trendRes = await client.query(
      'SELECT id, trend_name FROM t_trend_spotter_templates WHERE id = $1',
      [parseInt(trendId, 10)]
    );
    if (trendRes.rows.length === 0) {
      console.error('Trend not found:', trendId);
      process.exit(1);
    }
    const trend = trendRes.rows[0];
    console.log('Trend:', trend.id, trend.trend_name);
    console.log('');

    const videosRes = await client.query(
      `SELECT l.id AS video_id, l.source_url, l.apify_metadata, l.apify_views
       FROM t_video_trends vt
       JOIN t_trend_spotter_library l ON l.id = vt.video_id
       WHERE vt.trend_id = $1
       ORDER BY vt.video_id`,
      [trend.id]
    );

    const videoIds = videosRes.rows.map((r) => r.video_id);
    if (videoIds.length === 0) {
      console.log('No videos in this trend.');
      return;
    }

    const baselineRes = await client.query(
      'SELECT video_id, views AS baseline_views, recorded_at FROM video_baseline_impressions WHERE video_id = ANY($1::int[])',
      [videoIds]
    );
    const baselineByVideo = new Map(baselineRes.rows.map((r) => [r.video_id, { views: parseInt(r.baseline_views, 10), recorded_at: r.recorded_at }]));
    const baselineValueByVideo = new Map(baselineRes.rows.map((r) => [r.video_id, parseInt(r.baseline_views, 10)]));

    const latestRes = await client.query(
      `SELECT DISTINCT ON (video_id) video_id, views AS current_views, snapshot_date
       FROM video_impression_snapshots
       WHERE video_id = ANY($1::int[])
       ORDER BY video_id, snapshot_date DESC`,
      [videoIds]
    );
    const currentByVideo = new Map(latestRes.rows.map((r) => [r.video_id, { views: parseInt(r.current_views, 10), date: r.snapshot_date }]));

    const snapshotCountRes = await client.query(
      `SELECT video_id, COUNT(DISTINCT snapshot_date)::int AS cnt
       FROM video_impression_snapshots
       WHERE video_id = ANY($1::int[])
       GROUP BY video_id`,
      [videoIds]
    );
    const snapshotCountByVideo = new Map(snapshotCountRes.rows.map((r) => [r.video_id, r.cnt]));

    // Optional: raw dump for one video
    if (verboseVideoId != null && videoIds.includes(verboseVideoId)) {
      const b = baselineRes.rows.find((r) => r.video_id === verboseVideoId);
      const snapRows = await client.query(
        'SELECT snapshot_date, views FROM video_impression_snapshots WHERE video_id = $1 ORDER BY snapshot_date',
        [verboseVideoId]
      );
      const lib = videosRes.rows.find((r) => r.video_id === verboseVideoId);
      console.log('--- Raw DB for video', verboseVideoId, '---');
      console.log('video_baseline_impressions:', b ? { views: b.baseline_views, recorded_at: b.recorded_at } : 'no row');
      console.log('video_impression_snapshots:', snapRows.rows.length ? snapRows.rows : 'no rows');
      console.log('library: apify_views =', lib?.apify_views, '| metadata keys:', lib?.apify_metadata ? Object.keys(lib.apify_metadata) : []);
      const meta = lib?.apify_metadata;
      if (meta && typeof meta === 'object') {
        const keys = ['playCount', 'videoPlayCount', 'videoViewCount', 'viewCount', 'views', 'view_count', 'views_count', 'video_view_count'];
        keys.forEach((k) => { if (meta[k] != null) console.log('  metadata.' + k + ' =', meta[k]); });
      }
      const entryInfo = getEntry(verboseVideoId, baselineValueByVideo, lib);
      const curInfo = getCurrent(verboseVideoId, currentByVideo, lib);
      console.log('Computed entry:', entryInfo.value, '(' + entryInfo.source + ')');
      console.log('Computed current:', curInfo.value, '(' + curInfo.source + ')');
      console.log('');
    }

    let totalBaseline = 0;
    let totalCurrent = 0;

    console.log('Video ID | Entry (baseline) | Current (latest snapshot) | Snapshots | Source');
    console.log('-'.repeat(90));

    for (const row of videosRes.rows) {
      const vid = row.video_id;
      const entryInfo = getEntry(vid, baselineValueByVideo, row);
      const curInfo = getCurrent(vid, currentByVideo, row);
      const baseline = entryInfo.value;
      const currentViews = curInfo.value;
      const snapCount = snapshotCountByVideo.get(vid) ?? 0;
      const url = (row.source_url || '').slice(0, 50) + (row.source_url && row.source_url.length > 50 ? '...' : '');

      totalBaseline += baseline;
      totalCurrent += Number(currentViews);

      console.log(
        `${String(vid).padEnd(8)} | ${String(baseline).padStart(17)} | ${String(currentViews).padStart(26)} | ${String(snapCount).padStart(9)} | ${url}`
      );
    }

    console.log('-'.repeat(90));
    console.log('TOTAL    |', totalBaseline, '|', totalCurrent);
    console.log('');
    console.log('Entry   = video_baseline_impressions.views, else library (apify_metadata / apify_views).');
    console.log('Current = latest video_impression_snapshots.views, else library.apify_views.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
