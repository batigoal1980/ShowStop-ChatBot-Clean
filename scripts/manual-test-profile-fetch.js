#!/usr/bin/env node
/**
 * Manual test: fetch TikTok profile's latest 10 videos and print playCounts (impressions).
 *
 * Usage:
 *   node scripts/manual-test-profile-fetch.js                    # default: examplebrand
 *   node scripts/manual-test-profile-fetch.js <handle>           # e.g. examplebrand
 *   node scripts/manual-test-profile-fetch.js <handle> --write   # also write to brand_impression_daily (DB)
 */

require('dotenv').config();
const { Pool } = require('pg');
const { ApifyClient } = require('apify-client');

const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

const TIKTOK_PROFILE_ACTOR_ID = process.env.APIFY_TIKTOK_PROFILE_ACTOR_ID || 'OtzYfK1ndEGdwWFKQ';

const args = process.argv.slice(2);
const handle = args.find((a) => !a.startsWith('--')) || 'examplebrand';
const doWrite = args.includes('--write');

function getTodayPSTDate() {
  const pst = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const y = pst.getFullYear();
  const m = String(pst.getMonth() + 1).padStart(2, '0');
  const d = String(pst.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function run() {
  console.log('Manual test: TikTok profile fetch (latest 10 videos, playCount only)');
  console.log('Handle:', handle);
  console.log('Mode:', doWrite ? 'fetch + write to DB' : 'fetch only\n');

  const input = {
    excludePinnedPosts: false,
    profiles: [handle],
    resultsPerPage: 10,
    shouldDownloadCovers: false,
    shouldDownloadSlideshowImages: false,
    shouldDownloadSubtitles: false,
    shouldDownloadVideos: false
  };
  console.log('Apify input:', JSON.stringify(input, null, 2));
  console.log('');

  const runResult = await apifyClient.actor(TIKTOK_PROFILE_ACTOR_ID).call(input);
  const { items } = await apifyClient.dataset(runResult.defaultDatasetId).listItems();

  if (!items || items.length === 0) {
    console.log('No items returned from Apify.');
    return;
  }

  console.log(`Results: ${items.length} video(s)\n`);
  let totalViews = 0;
  let totalLikes = 0;
  items.forEach((item, i) => {
    const v = item.playCount ?? item.play_count ?? item.views ?? 0;
    const l = item.diggCount ?? item.likeCount ?? item.likes ?? 0;
    totalViews += Number(v) || 0;
    totalLikes += Number(l) || 0;
    const url = item.webVideoUrl || item.url || item.id || '—';
    console.log(`  ${i + 1}. playCount: ${v}, likes: ${l}`);
    console.log(`     ${url}`);
  });
  console.log('');
  console.log(`Total playCount (impressions): ${totalViews}`);
  console.log(`Total likes: ${totalLikes}`);
  console.log(`Video count: ${items.length}`);

  if (doWrite) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
    });
    const client = await pool.connect();
    try {
      const brandRow = await client.query(
        'SELECT id, name FROM brands WHERE tiktok_handle = $1 LIMIT 1',
        [handle]
      );
      if (brandRow.rows.length === 0) {
        console.log('\nNo brand found with tiktok_handle =', handle, '- skip DB write.');
        return;
      }
      const brand = brandRow.rows[0];
      const snapshotDate = getTodayPSTDate();
      await client.query(`
        INSERT INTO brand_impression_daily (brand_id, platform, snapshot_date, total_views, total_likes, video_count)
        VALUES ($1, 'tiktok', $2::date, $3, $4, $5)
        ON CONFLICT (brand_id, platform, snapshot_date) DO UPDATE SET
          total_views = EXCLUDED.total_views, total_likes = EXCLUDED.total_likes, video_count = EXCLUDED.video_count
      `, [brand.id, snapshotDate, totalViews, totalLikes, items.length]);
      console.log(`\nWrote brand_impression_daily for ${brand.name} (${snapshotDate}).`);
    } finally {
      client.release();
      await pool.end();
    }
  } else {
    console.log('\nDry run. Use --write to persist to brand_impression_daily.');
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Error:', err);
    process.exit(1);
  });
