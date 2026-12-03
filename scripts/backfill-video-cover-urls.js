/**
 * Backfill t_trend_spotter_video_covers from t_trend_spotter_library apify_metadata.
 * Downloads each cover image and uploads to S3, stores cover_url and cover_s3_url.
 * Join key: source_url. Run after creating the table (run-add-video-covers-migration.js).
 * Usage: node scripts/backfill-video-cover-urls.js [--dry-run] [--limit=N]
 *   --limit=1   process only the first N videos that have a cover (e.g. try one first)
 */
require('dotenv').config();
const { Pool } = require('pg');
const { uploadCoverToS3 } = require('./lib/upload-cover-to-s3');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
});

const DRY_RUN = process.argv.includes('--dry-run');
const limitMatch = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitMatch ? parseInt(limitMatch.split('=')[1], 10) : null;

function getCoverFromMetadata(apifyMetadata) {
  if (!apifyMetadata) return null;
  const meta = typeof apifyMetadata === 'string' ? (() => { try { return JSON.parse(apifyMetadata); } catch { return {}; } })() : apifyMetadata;
  const candidates = [
    meta.videoMeta?.coverUrl,
    meta.videoMeta?.originalCoverUrl,
    meta.dynamicCover,
    meta.originCover,
    meta.cover,
    meta.coverUrl,
    meta.cover_url,
    (meta.coverUrls && meta.coverUrls[0]),
    meta.coverMedium,
    meta.coverThumb,
    meta.displayUrl,
    meta.display_url,
    meta.itemInfo?.itemStruct?.videoMeta?.coverUrl,
    meta.itemInfo?.itemStruct?.videoMeta?.originalCoverUrl,
    meta.itemInfo?.itemStruct?.dynamicCover,
    meta.itemInfo?.itemStruct?.originCover,
    meta.itemInfo?.itemStruct?.cover,
    meta.itemInfo?.itemStruct?.coverUrl,
    meta.itemData?.videoMeta?.coverUrl,
    meta.itemData?.dynamicCover,
    meta.itemData?.originCover,
    meta.itemData?.cover,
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
    const { rows } = await client.query(`
      SELECT id, source_url, platform, apify_metadata
      FROM t_trend_spotter_library
      WHERE source_url IS NOT NULL AND source_url != ''
    `);
    const withCover = rows.filter((r) => getCoverFromMetadata(r.apify_metadata));
    console.log(`Library rows: ${rows.length}, with cover in metadata: ${withCover.length}\n`);
    let upserted = 0;
    let skipped = 0;
    let s3Failed = 0;
    if (LIMIT) console.log(`Limiting to first ${LIMIT} video(s) with a cover.\n`);
    for (const row of rows) {
      if (LIMIT !== null && upserted >= LIMIT) break;
      const coverUrl = getCoverFromMetadata(row.apify_metadata);
      if (!coverUrl) {
        skipped++;
        continue;
      }
      let coverS3Url = null;
      if (!DRY_RUN) {
        console.log(`Processing: ${row.source_url.slice(0, 70)}...`);
        console.log(`  Cover URL: ${coverUrl.slice(0, 70)}...`);
        coverS3Url = await uploadCoverToS3(coverUrl, row.source_url);
        if (coverS3Url) console.log(`  -> S3: ${coverS3Url}`);
        else { s3Failed++; console.log(`  -> S3 upload failed`); }
      } else {
        console.log(`[dry-run] ${row.source_url.slice(0, 60)}... -> ${coverUrl.slice(0, 50)}... (would upload to S3)`);
      }
      if (DRY_RUN) {
        upserted++;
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
    console.log(DRY_RUN
      ? `Dry run: would upsert ${upserted} cover(s), ${skipped} skipped (no cover in metadata).`
      : `Backfill done: ${upserted} row(s) upserted, ${skipped} skipped (no cover).${s3Failed ? ` ${s3Failed} S3 upload(s) failed.` : ''}`
    );
  } finally {
    client.release();
    pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
