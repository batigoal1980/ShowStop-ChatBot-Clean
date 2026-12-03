#!/usr/bin/env node
/**
 * Fetch daily total video impressions per brand (TikTok + Instagram) and store in brand_impression_daily.
 * Run at midnight PST (e.g. after fetch-trend-video-impressions.js).
 * Uses Apify profile/post scrapers to sum views for each brand's handles.
 */

require('dotenv').config();
const { Pool } = require('pg');
const { ApifyClient } = require('apify-client');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

// Same TikTok actor as trend spotter; supports profiles + resultsPerPage (latest 10 videos, track playCount only)
const TIKTOK_PROFILE_ACTOR_ID = process.env.APIFY_TIKTOK_PROFILE_ACTOR_ID || 'OtzYfK1ndEGdwWFKQ';

function getTodayPSTDate() {
  const pst = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const y = pst.getFullYear();
  const m = String(pst.getMonth() + 1).padStart(2, '0');
  const d = String(pst.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Fetch latest 10 videos for a TikTok profile and sum playCount (impressions).
 * Returns totals and raw items for brand_video_daily.
 */
async function getTiktokProfileVideos(handle) {
  if (!handle) return { totalViews: 0, totalLikes: 0, videoCount: 0, items: [] };
  try {
    const run = await apifyClient.actor(TIKTOK_PROFILE_ACTOR_ID).call({
      excludePinnedPosts: false,
      profiles: [handle],
      resultsPerPage: 10,
      shouldDownloadCovers: false,
      shouldDownloadSlideshowImages: false,
      shouldDownloadSubtitles: false,
      shouldDownloadVideos: false
    });
    const { items } = await apifyClient.dataset(run.defaultDatasetId).listItems();
    let totalViews = 0;
    let totalLikes = 0;
    (items || []).forEach((item) => {
      const v = item.playCount ?? item.play_count ?? item.views ?? 0;
      const l = item.diggCount ?? item.likeCount ?? item.likes ?? 0;
      totalViews += Number(v) || 0;
      totalLikes += Number(l) || 0;
    });
    return { totalViews, totalLikes, videoCount: items?.length || 0, items: items || [] };
  } catch (err) {
    console.warn(`[fetch-brand-impressions] TikTok ${handle}:`, err.message);
    return { totalViews: 0, totalLikes: 0, videoCount: 0, items: [] };
  }
}

async function run() {
  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();
  console.log(`[fetch-brand-impressions] Snapshot date (PST): ${snapshotDate}`);

  try {
    const { rows: brands } = await client.query('SELECT id, name, tiktok_handle, instagram_handle FROM brands');
    if (brands.length === 0) {
      console.log('[fetch-brand-impressions] No brands found.');
      return;
    }

    for (const brand of brands) {
      if (brand.tiktok_handle) {
        const { totalViews, totalLikes, videoCount, items } = await getTiktokProfileVideos(brand.tiktok_handle);
        await client.query(`
          INSERT INTO brand_impression_daily (brand_id, platform, snapshot_date, total_views, total_likes, video_count)
          VALUES ($1, 'tiktok', $2::date, $3, $4, $5)
          ON CONFLICT (brand_id, platform, snapshot_date) DO UPDATE SET
            total_views = EXCLUDED.total_views, total_likes = EXCLUDED.total_likes, video_count = EXCLUDED.video_count
        `, [brand.id, snapshotDate, totalViews, totalLikes, videoCount]);
        console.log(`[fetch-brand-impressions] ${brand.name} TikTok: ${totalViews} views (${videoCount} videos)`);
        // Store daily top 10 per video for Example Brand top-10 page
        await client.query('DELETE FROM brand_video_daily WHERE brand_id = $1 AND platform = $2 AND snapshot_date = $3::date', [brand.id, 'tiktok', snapshotDate]);
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const vid = item.id || item.videoId || item.webVideoUrl || item.url || `pos-${i}`;
          const playCount = Number(item.playCount ?? item.play_count ?? item.views ?? 0) || 0;
          const likes = Number(item.diggCount ?? item.likeCount ?? item.likes ?? 0) || 0;
          await client.query(`
            INSERT INTO brand_video_daily (brand_id, platform, snapshot_date, video_identifier, play_count, likes, position)
            VALUES ($1, 'tiktok', $2::date, $3, $4, $5, $6)
          `, [brand.id, snapshotDate, String(vid).slice(0, 500), playCount, likes, i + 1]);
        }
      }
      // Instagram not tracked for now (different endpoints)
    }
  } finally {
    client.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[fetch-brand-impressions] Error:', err);
    process.exit(1);
  });
