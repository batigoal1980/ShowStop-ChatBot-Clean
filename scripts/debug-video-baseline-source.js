#!/usr/bin/env node
/**
 * Debug where a video's baseline comes from (table vs fallback).
 * Uses t_trend_spotter_library (Swipe File / trend UI). Optionally compares with t_trend_spotter_videos.
 * Usage: node scripts/debug-video-baseline-source.js jfleaux
 *        node scripts/debug-video-baseline-source.js @jfleaux
 *        node scripts/debug-video-baseline-source.js <video_id>
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

function getMetaViews(row) {
  const meta = row.apify_metadata && typeof row.apify_metadata === 'object' ? row.apify_metadata : {};
  const keys = ['playCount', 'videoPlayCount', 'videoViewCount', 'viewCount', 'views', 'view_count', 'views_count', 'video_view_count'];
  for (const k of keys) {
    const v = meta[k];
    if (v != null) {
      const n = parseInt(v, 10);
      if (!isNaN(n)) return { key: k, value: n };
    }
  }
  if (meta.edge_media_preview && meta.edge_media_preview.count != null) {
    const n = parseInt(meta.edge_media_preview.count, 10);
    if (!isNaN(n)) return { key: 'edge_media_preview.count', value: n };
  }
  return null;
}

async function main() {
  const arg = (process.argv[2] || '').trim().replace(/^@/, '');
  if (!arg) {
    console.error('Usage: node scripts/debug-video-baseline-source.js <username or video_id>');
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    const videoId = parseInt(arg, 10);
    let libraryRow;

    if (Number.isInteger(videoId) && String(videoId) === arg) {
      libraryRow = (await client.query(
        'SELECT id, source_url, apify_author_username, apify_views, apify_metadata FROM t_trend_spotter_library WHERE id = $1',
        [videoId]
      )).rows[0];
    } else {
      libraryRow = (await client.query(
        'SELECT id, source_url, apify_author_username, apify_views, apify_metadata FROM t_trend_spotter_library WHERE LOWER(apify_author_username) = LOWER($1)',
        [arg]
      )).rows[0];
      if (!libraryRow && (await client.query('SELECT 1 FROM t_trend_spotter_library WHERE apify_author_username ILIKE $1', ['%' + arg + '%'])).rows.length > 0) {
        const rows = (await client.query(
          'SELECT id, source_url, apify_author_username, apify_views, apify_metadata FROM t_trend_spotter_library WHERE apify_author_username ILIKE $1',
          ['%' + arg + '%']
        )).rows;
        console.log('Multiple matches. Using first:');
        libraryRow = rows[0];
      }
    }

    if (!libraryRow) {
      console.error('No library video found for:', arg);
      process.exit(1);
    }

    const vid = libraryRow.id;
    const username = libraryRow.apify_author_username || '';
    const sourceUrl = libraryRow.source_url || '';

    console.log('VIDEO (used by Swipe File & trend UI)');
    console.log('  Table: t_trend_spotter_library');
    console.log('  id:', vid, '|', '@' + username);
    console.log('  source_url:', sourceUrl);
    console.log('');

    const baselineRow = (await client.query(
      'SELECT video_id, views, recorded_at FROM video_baseline_impressions WHERE video_id = $1',
      [vid]
    )).rows[0];

    const latestSnap = (await client.query(
      'SELECT views, snapshot_date FROM video_impression_snapshots WHERE video_id = $1 ORDER BY snapshot_date DESC LIMIT 1',
      [vid]
    )).rows[0];

    const apifyViews = libraryRow.apify_views != null ? parseInt(libraryRow.apify_views, 10) : null;
    const metaViews = getMetaViews(libraryRow);

    console.log('--- SOURCES (baseline = first non-null) ---');
    console.log('1. video_baseline_impressions:', baselineRow ? `${Number(baselineRow.views).toLocaleString()} (recorded ${baselineRow.recorded_at})` : 'no row');
    console.log('2. Library apify_views:      ', apifyViews != null ? apifyViews.toLocaleString() : 'null');
    console.log('3. Metadata view field:       ', metaViews ? `${metaViews.key} = ${metaViews.value.toLocaleString()}` : 'none');
    console.log('4. Latest snapshot:           ', latestSnap ? `${Number(latestSnap.views).toLocaleString()} (${latestSnap.snapshot_date})` : 'no snapshot');
    console.log('');

    const fromTable = baselineRow ? parseInt(baselineRow.views, 10) : null;
    const fromMeta = metaViews ? metaViews.value : null;
    const fromLib = apifyViews;

    const baseline = fromTable ?? fromMeta ?? fromLib ?? 0;
    let source = '0 (no data)';
    if (fromTable != null) source = `video_baseline_impressions.views = ${fromTable.toLocaleString()}`;
    else if (fromMeta != null) source = `apify_metadata.${metaViews.key} = ${fromMeta.toLocaleString()}`;
    else if (fromLib != null) source = `t_trend_spotter_library.apify_views = ${fromLib.toLocaleString()}`;

    console.log('--- BASELINE USED IN UI ---');
    console.log('Baseline:', baseline.toLocaleString(), '←', source);
    console.log('');

    if (sourceUrl) {
      const videosTableRows = (await client.query(
        'SELECT id, template_id, source_url, apify_views FROM t_trend_spotter_videos WHERE source_url = $1',
        [sourceUrl]
      )).rows;
      if (videosTableRows.length > 0) {
        console.log('--- t_trend_spotter_videos (different table; NOT used for trend/Swipe File UI) ---');
        videosTableRows.forEach((r, i) => {
          console.log(`  Row ${i + 1}: id=${r.id} template_id=${r.template_id} apify_views=${r.apify_views != null ? r.apify_views : 'null'}`);
        });
        console.log('  ^ If these differ from library, the UI uses t_trend_spotter_library only.');
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
