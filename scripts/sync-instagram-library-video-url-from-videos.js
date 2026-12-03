#!/usr/bin/env node
/**
 * For Instagram: copy S3 video_url from t_trend_spotter_videos into t_trend_spotter_library
 * when library has Apify-cache video_url. Match by source_url (normalized: strip query and trailing slash).
 *
 * Usage: node scripts/sync-instagram-library-video-url-from-videos.js [--apply] [--debug]
 *   Without --apply: dry run (log what would be updated).
 *   --debug: print counts and samples to see why no matches.
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const APPLY = process.argv.includes('--apply');
const DEBUG = process.argv.includes('--debug');

function isApifyUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.includes('apify.com');
}

function isS3Url(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim().toLowerCase();
  return u.includes('s3.') || u.includes('s3-') || u.includes('amazonaws.com');
}

function normalizeSourceUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

async function run() {
  const client = await pool.connect();
  try {
    if (!APPLY) console.log('--- DRY RUN (use --apply to write changes) ---\n');

    // Instagram library rows whose video_url looks like Apify (candidate for update)
    const libRows = (await client.query(
      `SELECT id, user_id, source_url, video_url, platform FROM t_trend_spotter_library
       WHERE platform = 'instagram' AND source_url IS NOT NULL AND source_url != ''`
    )).rows;

    // Instagram videos rows with S3 video_url, keyed by normalized source_url
    const vidRows = (await client.query(
      `SELECT source_url, video_url FROM t_trend_spotter_videos
       WHERE platform = 'instagram' AND source_url IS NOT NULL AND source_url != '' AND video_url IS NOT NULL AND video_url != ''`
    )).rows;

    const videosBySource = new Map();
    let videosWithS3 = 0;
    for (const r of vidRows) {
      const norm = normalizeSourceUrl(r.source_url);
      if (!norm) continue;
      if (!isS3Url(r.video_url)) continue;
      videosWithS3++;
      if (!videosBySource.has(norm)) videosBySource.set(norm, r.video_url);
    }

    if (DEBUG) {
      console.log('Instagram library rows:', libRows.length);
      console.log('Instagram videos rows (total):', vidRows.length);
      console.log('Instagram videos rows with S3 video_url:', videosWithS3);
      console.log('Unique normalized source_urls with S3 (map size):', videosBySource.size);
      const libNorms = new Set(libRows.map(r => normalizeSourceUrl(r.source_url)).filter(Boolean));
      const vidNorms = new Set(videosBySource.keys());
      const overlap = [...libNorms].filter(n => vidNorms.has(n));
      console.log('Library normalized source_urls:', libNorms.size);
      console.log('Overlap (library source_url in videos map):', overlap.length);
      if (libRows.length > 0) {
        console.log('Sample library: id=%s source_url=%s video_url_type=%s', libRows[0].id, (libRows[0].source_url || '').slice(0, 50), !libRows[0].video_url ? 'empty' : isApifyUrl(libRows[0].video_url) ? 'apify' : isS3Url(libRows[0].video_url) ? 's3' : 'other');
      }
      if (vidRows.length > 0) {
        console.log('Sample videos: source_url=%s video_url_type=%s', (vidRows[0].source_url || '').slice(0, 50), !vidRows[0].video_url ? 'empty' : isApifyUrl(vidRows[0].video_url) ? 'apify' : isS3Url(vidRows[0].video_url) ? 's3' : 'other');
      }
      console.log('');
    }

    let updated = 0;
    for (const row of libRows) {
      const norm = normalizeSourceUrl(row.source_url);
      if (!norm) continue;
      const s3VideoUrl = videosBySource.get(norm);
      if (!s3VideoUrl) continue;
      if (row.video_url === s3VideoUrl) continue;
      // Update to S3 whenever we have a match and library differs (replace Apify, "other", or empty)

      console.log(`[library] id=${row.id} source_url=${row.source_url || ''}`);
      console.log(`  current video_url=${row.video_url || '(empty)'}`);
      console.log(`  -> video_url=${s3VideoUrl}`);

      if (APPLY) {
        await client.query(
          `UPDATE t_trend_spotter_library SET video_url = $1, updated_at = NOW() WHERE id = $2`,
          [s3VideoUrl, row.id]
        );
        updated++;
      }
    }

    console.log(`\nInstagram library: ${APPLY ? updated + ' row(s) updated' : 'dry run done'}.`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
