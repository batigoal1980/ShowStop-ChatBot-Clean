#!/usr/bin/env node
/**
 * Debug + re-fetch a single video from Apify by URL, username, or video_id.
 * Prefer URL so the correct video is fetched (same creator can have multiple library rows).
 * Updates library (apify_views, apify_likes, apify_comments, apify_shares, apify_metadata)
 * and inserts today's snapshot. Baseline is left unchanged (DO NOTHING).
 * Usage: node scripts/refetch-video-from-apify.js "https://www.tiktok.com/@jfleaux/video/7594520172002561310"
 *        node scripts/refetch-video-from-apify.js jfleaux   (picks first match by username - use URL if multiple)
 *        node scripts/refetch-video-from-apify.js <video_id>
 */

require('dotenv').config();
const { Pool } = require('pg');
const { downloadVideosWithApify, getEngagementFromApifyItem } = require('./process-trend-spotter-urls.js');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

function normalizeUrl(url) {
  return (url || '').trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

function isUrl(arg) {
  const s = (arg || '').trim();
  return (s.startsWith('http://') || s.startsWith('https://')) && (s.includes('tiktok.com') || s.includes('instagram.com'));
}

function getTodayPSTDate() {
  const pst = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const y = pst.getFullYear();
  const m = String(pst.getMonth() + 1).padStart(2, '0');
  const d = String(pst.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function run() {
  const arg = (process.argv[2] || '').trim().replace(/^@/, '');
  if (!arg) {
    console.error('Usage: node scripts/refetch-video-from-apify.js <url or username or video_id>');
    console.error('  Example (preferred): node scripts/refetch-video-from-apify.js "https://www.tiktok.com/@jfleaux/video/7594520172002561310"');
    process.exit(1);
  }

  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();

  try {
    let libraryRow;
    if (isUrl(arg)) {
      const urlNorm = normalizeUrl(arg);
      const allByUrl = (await client.query(
        'SELECT id, source_url, apify_author_username, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE source_url = $1 OR source_url = $2 OR RTRIM(source_url, \'/\') = $3',
        [arg.trim(), urlNorm, urlNorm]
      )).rows;
      libraryRow = allByUrl.find(r => normalizeUrl(r.source_url) === urlNorm) || allByUrl[0];
      if (!libraryRow) {
        const videoIdFromUrl = urlNorm.split('/').filter(Boolean).pop() || '';
        const anyMatch = (await client.query(
          'SELECT id, source_url, apify_author_username FROM t_trend_spotter_library WHERE source_url LIKE $1',
          [videoIdFromUrl ? '%' + videoIdFromUrl + '%' : urlNorm + '%']
        )).rows;
        libraryRow = anyMatch.find(r => normalizeUrl(r.source_url) === urlNorm) || null;
        if (!libraryRow && anyMatch.length > 0) {
          console.log('No exact URL match. Candidates:');
          anyMatch.forEach(r => console.log('  id', r.id, r.source_url));
          process.exit(1);
        }
      }
    } else {
      const videoIdNum = parseInt(arg, 10);
      if (String(videoIdNum) === arg) {
        libraryRow = (await client.query(
          'SELECT id, source_url, apify_author_username, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE id = $1',
          [videoIdNum]
        )).rows[0];
      } else {
        const rows = (await client.query(
          'SELECT id, source_url, apify_author_username, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE LOWER(apify_author_username) = LOWER($1) ORDER BY id',
          [arg]
        )).rows;
        if (rows.length > 1) {
          console.warn('Multiple library rows for @' + arg + '. Using first by id. Prefer URL to target a specific video:');
          rows.forEach(r => console.warn('  id', r.id, '|', r.source_url));
        }
        libraryRow = rows[0];
        if (!libraryRow) {
          const likeRows = (await client.query(
            'SELECT id, source_url, apify_author_username, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE apify_author_username ILIKE $1 ORDER BY id',
            ['%' + arg + '%']
          )).rows;
          if (likeRows.length > 0) {
            console.warn('Using first partial username match.');
            libraryRow = likeRows[0];
          }
        }
      }
    }

    if (!libraryRow) {
      console.error('No library video found for:', arg);
      process.exit(1);
    }

    const videoId = libraryRow.id;
    const url = libraryRow.source_url;
    if (!url || !url.trim()) {
      console.error('Video has no source_url.');
      process.exit(1);
    }

    console.log('--- BEFORE (current DB) ---');
    console.log('  id:', videoId, '|', '@' + (libraryRow.apify_author_username || ''));
    console.log('  apify_views:', libraryRow.apify_views, '| likes:', libraryRow.apify_likes, '| comments:', libraryRow.apify_comments, '| shares:', libraryRow.apify_shares);
    console.log('  source_url:', url.slice(0, 70) + (url.length > 70 ? '...' : ''));
    console.log('');
    console.log('--- FETCHING FROM APIFY ---');
    const results = await downloadVideosWithApify([url]);
    const r = results && (Array.isArray(results) ? results[0] : results);
    if (!r || !r.metadata) {
      console.error('No Apify result for this URL.');
      process.exit(1);
    }

    const meta = r.metadata || {};
    const { views, likes, comments, shares } = getEngagementFromApifyItem(meta);
    const authorUsername = meta.authorMeta?.uniqueId || meta.authorMeta?.name || meta.author?.username || meta.username || null;
    const videoUrl = meta.videoUrl || meta.video_url || meta.mediaUrls?.[0] || meta.webVideoUrl || null;
    console.log('  Apify returned: views', views, '| likes', likes, '| comments', comments, '| shares', shares);
    if (authorUsername) console.log('  author:', authorUsername);
    if (meta.playCount != null) console.log('  (metadata.playCount:', meta.playCount + ')');
    console.log('');

    await client.query(`
      UPDATE t_trend_spotter_library
      SET apify_views = $1, apify_likes = $2, apify_comments = $3, apify_shares = $4, apify_metadata = $5, apify_author_username = COALESCE($6, apify_author_username), video_url = COALESCE($7, video_url), updated_at = NOW()
      WHERE id = $8
    `, [views, likes, comments, shares, JSON.stringify(meta), authorUsername, videoUrl, videoId]);

    await client.query(`
      INSERT INTO video_impression_snapshots (video_id, snapshot_date, views, likes, comments, shares)
      VALUES ($1, $2::date, $3, $4, $5, $6)
      ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
        views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares
    `, [videoId, snapshotDate, views, likes, comments, shares]);

    const afterRow = (await client.query(
      'SELECT id, source_url, apify_author_username, apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE id = $1',
      [videoId]
    )).rows[0];
    console.log('--- DONE (verify in DB) ---');
    console.log('  Library + snapshot updated. Snapshot date:', snapshotDate);
    if (afterRow) {
      console.log('  DB row now: id', afterRow.id, '|', afterRow.apify_author_username, '| views', afterRow.apify_views, '| likes', afterRow.apify_likes, '| comments', afterRow.apify_comments, '| shares', afterRow.apify_shares);
    }
    console.log('  Baseline unchanged (video_baseline_impressions DO NOTHING).');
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
