#!/usr/bin/env node
/**
 * Backfill t_trend_spotter_video_covers by re-fetching each library video from Apify,
 * extracting the cover URL from the fresh response, uploading the image to S3, and upserting.
 * Use this when stored apify_metadata has no cover fields (e.g. old data or different structure).
 *
 * Usage: node scripts/backfill-video-covers-from-apify.js [--limit=N] [--batch=N] [--platform=instagram|tiktok] [--dry-run]
 *   --limit=1    process only N library videos (default: all)
 *   --batch=20   Apify batch size per platform (default: 20)
 *   --platform=instagram  only process Instagram videos (use with --limit=1 to test one IG)
 *   --platform=tiktok     only process TikTok videos
 *   --dry-run    only fetch from Apify and log; do not upload to S3 or write to DB
 */
require('dotenv').config();
const { Pool } = require('pg');
const { downloadVideosWithApify } = require('./process-trend-spotter-urls');
const { uploadCoverToS3 } = require('./lib/upload-cover-to-s3');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
});

const DRY_RUN = process.argv.includes('--dry-run');
const limitMatch = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitMatch ? parseInt(limitMatch.split('=')[1], 10) : null;
const batchMatch = process.argv.find((a) => a.startsWith('--batch='));
const BATCH_SIZE = batchMatch ? parseInt(batchMatch.split('=')[1], 10) : 20;
const platformMatch = process.argv.find((a) => a.startsWith('--platform='));
const PLATFORM = platformMatch ? platformMatch.split('=')[1].toLowerCase() : null;

function normalizeUrl(url) {
  return (url || '').trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

/** Extract cover URL from a fresh Apify item. TikTok: videoMeta.coverUrl or hashtags[].cover. IG: displayUrl. */
function getCoverFromApifyItem(meta) {
  if (!meta) return null;
  const candidates = [
    meta.videoMeta?.coverUrl,
    meta.videoMeta?.originalCoverUrl,
    meta.cover,
    meta.dynamicCover,
    meta.originCover,
    meta.coverUrl,
    meta.cover_url,
    (meta.coverUrls && meta.coverUrls[0]),
    meta.coverMedium,
    meta.coverThumb,
    meta.displayUrl,
    meta.display_url,
    meta.itemInfo?.itemStruct?.videoMeta?.coverUrl,
    meta.itemInfo?.itemStruct?.videoMeta?.originalCoverUrl,
    meta.itemInfo?.itemStruct?.cover,
    meta.itemInfo?.itemStruct?.dynamicCover,
    meta.itemInfo?.itemStruct?.originCover,
    meta.itemInfo?.itemStruct?.coverUrl,
    meta.itemData?.videoMeta?.coverUrl,
    meta.itemData?.cover,
    meta.itemData?.dynamicCover,
    meta.itemData?.originCover,
    meta.itemData?.coverUrl,
    meta.video?.cover,
    meta.video?.dynamicCover,
    meta.video?.originCover,
  ];
  for (const url of candidates) {
    if (url && typeof url === 'string' && url.trim()) return url.trim();
  }
  const firstHashtagCover = Array.isArray(meta.hashtags) && meta.hashtags.find((h) => h && h.cover && typeof h.cover === 'string' && h.cover.trim());
  if (firstHashtagCover && firstHashtagCover.cover.trim()) return firstHashtagCover.cover.trim();
  return null;
}

async function main() {
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      PLATFORM
        ? `SELECT id, source_url, platform FROM t_trend_spotter_library
           WHERE source_url IS NOT NULL AND source_url != '' AND LOWER(platform) = $1 ORDER BY id`
        : `SELECT id, source_url, platform FROM t_trend_spotter_library
           WHERE source_url IS NOT NULL AND source_url != '' ORDER BY id`,
      PLATFORM ? [PLATFORM] : []
    );
    const toProcess = LIMIT ? rows.slice(0, LIMIT) : rows;
    console.log(`Library${PLATFORM ? ` (${PLATFORM} only)` : ''}: ${rows.length} row(s). Will process: ${toProcess.length} (batch size: ${BATCH_SIZE}). Refetching from Apify...\n`);

    let upserted = 0;
    let skipped = 0;
    let s3Failed = 0;
    let apifyFailed = 0;

    for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
      const batch = toProcess.slice(i, i + BATCH_SIZE);
      const urls = batch.map((r) => r.source_url);
      console.log(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: fetching ${urls.length} video(s) from Apify...`);
      let results;
      try {
        results = await downloadVideosWithApify(urls);
      } catch (err) {
        console.error(`  Apify batch failed:`, err.message);
        apifyFailed += batch.length;
        continue;
      }
      const byUrl = new Map();
      for (const r of results) {
        if (r && r.sourceUrl) byUrl.set(normalizeUrl(r.sourceUrl), r);
      }
      for (const row of batch) {
        const norm = normalizeUrl(row.source_url);
        const result = byUrl.get(norm);
        if (!result || !result.metadata) {
          if (!result && batch.length <= 3) console.log(`  No Apify result for: ${row.source_url.slice(0, 60)}...`);
          skipped++;
          continue;
        }
        const coverUrl = getCoverFromApifyItem(result.metadata);
        if (!coverUrl) {
          if (batch.length <= 3) console.log(`  No cover in metadata. Keys: ${Object.keys(result.metadata).join(', ')}`);
          skipped++;
          continue;
        }
        if (DRY_RUN) {
          console.log(`  [dry-run] ${row.source_url.slice(0, 60)}... -> cover: ${coverUrl.slice(0, 50)}... (would upload to S3)`);
          upserted++;
          continue;
        }
        const coverS3Url = await uploadCoverToS3(coverUrl, row.source_url);
        if (!coverS3Url) {
          s3Failed++;
          continue;
        }
        await client.query(`
          INSERT INTO t_trend_spotter_video_covers (source_url, cover_url, cover_s3_url, platform)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (source_url) DO UPDATE SET
            cover_url = EXCLUDED.cover_url,
            cover_s3_url = COALESCE(EXCLUDED.cover_s3_url, t_trend_spotter_video_covers.cover_s3_url),
            platform = EXCLUDED.platform,
            updated_at = NOW()
        `, [row.source_url, coverUrl, coverS3Url, row.platform || null]);
        upserted++;
      }
    }

    console.log(DRY_RUN
      ? `\nDry run: would upsert ${upserted} cover(s), ${skipped} skipped (no Apify result or no cover).`
      : `\nDone: ${upserted} row(s) upserted, ${skipped} skipped (no result/cover).${s3Failed ? ` ${s3Failed} S3 upload(s) failed.` : ''}${apifyFailed ? ` ${apifyFailed} Apify fetch(es) failed.` : ''}`
    );
  } finally {
    client.release();
    pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
