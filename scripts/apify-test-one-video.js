#!/usr/bin/env node
/**
 * One Apify test request for a single video URL — prints raw response impression fields.
 * Usage: node scripts/apify-test-one-video.js "<video_url>"
 *    or: node scripts/apify-test-one-video.js --video <library_video_id>
 * Example: node scripts/apify-test-one-video.js "https://www.tiktok.com/@serenapagee/video/75930665..."
 *          node scripts/apify-test-one-video.js --video 411
 */

require('dotenv').config();
const { ApifyClient } = require('apify-client');
const { Pool } = require('pg');

const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
}) : null;

const TIKTOK_ACTOR_ID = 'OtzYfK1ndEGdwWFKQ';
const IG_ACTOR_ID = 'shu8hvrXbJbY3Eb9W';

function getPlatform(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.includes('tiktok.com')) return 'tiktok';
  if (url.includes('instagram.com')) return 'instagram';
  return null;
}

async function main() {
  let url = process.argv[2];
  if (process.argv[2] === '--video' && process.argv[3]) {
    const videoId = process.argv[3];
    if (!pool) {
      console.error('DATABASE_URL required for --video lookup.');
      process.exit(1);
    }
    const r = await pool.query('SELECT source_url FROM t_trend_spotter_library WHERE id = $1', [videoId]);
    if (!r.rows[0]) {
      console.error('Video not found:', videoId);
      process.exit(1);
    }
    url = r.rows[0].source_url;
    console.log('Resolved video', videoId, '->', url?.slice(0, 70) + '...');
    await pool.end();
  }
  if (!url) {
    console.error('Usage: node scripts/apify-test-one-video.js "<video_url>"');
    console.error('   or: node scripts/apify-test-one-video.js --video <library_video_id>');
    process.exit(1);
  }

  const platform = getPlatform(url);
  if (!platform) {
    console.error('URL must be TikTok or Instagram.');
    process.exit(1);
  }

  let actorId, input;
  if (platform === 'tiktok') {
    actorId = TIKTOK_ACTOR_ID;
    input = {
      postURLs: [url],
      shouldDownloadVideos: false,
      shouldDownloadCovers: false,
      shouldDownloadSubtitles: false,
      shouldDownloadSlideshowImages: false
    };
  } else {
    actorId = IG_ACTOR_ID;
    input = {
      directUrls: [url],
      resultsType: 'posts',
      resultsLimit: 1
    };
  }

  console.log('Calling Apify actor', actorId, 'for:', url.slice(0, 60) + '...');
  const run = await apifyClient.actor(actorId).call(input);
  const { items } = await apifyClient.dataset(run.defaultDatasetId).listItems();

  if (!items || items.length === 0) {
    console.log('No items in dataset.');
    return;
  }

  const item = items[0];
  const impressionKeys = [
    'playCount', 'play_count', 'videoPlayCount', 'videoViewCount', 'viewCount', 'views',
    'view_count', 'views_count', 'video_view_count',
    'edge_media_preview', 'diggCount', 'commentCount', 'shareCount'
  ];

  console.log('\n--- Raw item keys ---');
  console.log(Object.keys(item).join(', '));

  console.log('\n--- Impression-related fields (raw values) ---');
  for (const k of impressionKeys) {
    const v = item[k];
    if (v !== undefined && v !== null) console.log(`  ${k}: ${JSON.stringify(v)} (type: ${typeof v})`);
  }

  console.log('\n--- Full item (JSON, truncated 4k) ---');
  console.log(JSON.stringify(item, null, 2).slice(0, 4000));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
