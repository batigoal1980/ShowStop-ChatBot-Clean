#!/usr/bin/env node
/**
 * Re-run Apify fetch + Gemini analysis for all videos in the portal (library + trend videos).
 * Updates t_trend_spotter_library and t_trend_spotter_videos with new video_url (S3), apify_metadata,
 * and Gemini fields. Does NOT change t_trend_spotter_templates.
 *
 * TikTok only (Instagram URLs are skipped).
 *
 * Usage: node scripts/refresh-all-videos-apify-gemini.js [--apply] [--batch N] [--limit N] [--oldest N] [--urls=url1,url2,...]
 *   Without --apply: dry run (fetch + analyze but do not UPDATE DB).
 *   --batch N: process N URLs per batch (default 10).
 *   --limit N: process only first N distinct URLs (for testing).
 *   --oldest N: process only the N TikTok URLs with the oldest updated_at (e.g. after an interrupted run).
 *   --urls=url1,url2,...: process only these TikTok URLs (comma-separated).
 */

require('dotenv').config();
const { Pool } = require('pg');
const { processTrendSpotterUrls, buildUpdateRowFromAnalysis } = require('./process-trend-spotter-urls.js');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const APPLY = process.argv.includes('--apply');
const BATCH_ARG = process.argv.find(a => a.startsWith('--batch='));
const BATCH_SIZE = BATCH_ARG ? Math.max(1, parseInt(BATCH_ARG.split('=')[1], 10)) : 10;
const LIMIT_ARG = process.argv.find(a => a.startsWith('--limit='));
const URL_LIMIT = LIMIT_ARG ? Math.max(1, parseInt(LIMIT_ARG.split('=')[1], 10)) : null;
const OLDEST_ARG = process.argv.find(a => a.startsWith('--oldest='));
const OLDEST_N = OLDEST_ARG ? Math.max(1, parseInt(OLDEST_ARG.split('=')[1], 10)) : null;
const URLS_ARG = process.argv.find(a => a.startsWith('--urls='));
const EXPLICIT_URLS = URLS_ARG ? URLS_ARG.split('=')[1].split(',').map(u => u.trim()).filter(Boolean) : null;

function normalizeSourceUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

async function run() {
  const client = await pool.connect();
  try {
    if (!APPLY) console.log('--- DRY RUN (use --apply to write updates) ---\n');
    console.log(`Batch size: ${BATCH_SIZE} URLs per Apify+Gemini run\n`);

    let uniqueUrls;
    if (EXPLICIT_URLS != null && EXPLICIT_URLS.length > 0) {
      const byNorm = new Map();
      for (const url of EXPLICIT_URLS) {
        if (!url || !url.includes('tiktok.com')) continue;
        const n = normalizeSourceUrl(url);
        if (!n) continue;
        if (!byNorm.has(n)) byNorm.set(n, url);
      }
      uniqueUrls = [...byNorm.values()];
      console.log(`Explicit URLs: processing ${uniqueUrls.length} TikTok URL(s) (--urls=...).\n`);
    } else if (OLDEST_N != null) {
      // Process only the N TikTok URLs with the oldest updated_at (e.g. not yet refreshed after interrupt)
      const oldestRes = await client.query(
        `SELECT source_url
         FROM (
           SELECT source_url, MIN(l.updated_at) AS updated_at
           FROM t_trend_spotter_library l
           WHERE l.source_url IS NOT NULL AND l.source_url != '' AND l.source_url LIKE '%tiktok.com%'
           GROUP BY l.source_url
           ORDER BY MIN(l.updated_at) ASC
           LIMIT $1
         ) sub`,
        [OLDEST_N]
      );
      const byNorm = new Map();
      for (const r of oldestRes.rows) {
        const url = r.source_url;
        const n = normalizeSourceUrl(url);
        if (!n) continue;
        if (!byNorm.has(n)) byNorm.set(n, url);
      }
      uniqueUrls = [...byNorm.values()];
      console.log(`Oldest ${OLDEST_N}: processing ${uniqueUrls.length} TikTok URLs (oldest updated_at).\n`);
    } else {
      // All distinct source_urls from library and videos (no templates)
      const res = await client.query(`
        SELECT DISTINCT source_url FROM (
          SELECT source_url FROM t_trend_spotter_library WHERE source_url IS NOT NULL AND source_url != ''
          UNION
          SELECT source_url FROM t_trend_spotter_videos WHERE source_url IS NOT NULL AND source_url != ''
        ) u
        ORDER BY source_url
      `);
      const allUrls = res.rows.map(r => r.source_url);
      const byNorm = new Map();
      for (const url of allUrls) {
        const n = normalizeSourceUrl(url);
        if (!n) continue;
        if (!byNorm.has(n)) byNorm.set(n, url);
      }
      uniqueUrls = [...byNorm.values()].filter(url => url && url.includes('tiktok.com'));
      console.log(`TikTok-only: ${uniqueUrls.length} distinct source_urls (Instagram skipped).\n`);
      if (URL_LIMIT != null) {
        uniqueUrls = uniqueUrls.slice(0, URL_LIMIT);
        console.log(`Limit: processing first ${URL_LIMIT} URLs only (--limit=${URL_LIMIT}).\n`);
      }
    }
    console.log(`Total distinct source_urls to process: ${uniqueUrls.length}\n`);

    let libUpdated = 0;
    let vidUpdated = 0;
    let failed = 0;

    for (let i = 0; i < uniqueUrls.length; i += BATCH_SIZE) {
      const batch = uniqueUrls.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(uniqueUrls.length / BATCH_SIZE);
      console.log(`\n--- Batch ${batchNum}/${totalBatches} (${batch.length} URLs) ---`);
      try {
        const result = await processTrendSpotterUrls(batch, null, false, null, null, false, { returnAnalysesOnly: true });
        const analyses = result.videoAnalyses || [];
        if (analyses.length === 0) {
          console.log('  No analyses returned for this batch.');
          failed += batch.length;
          continue;
        }
        for (const analysis of analyses) {
          const norm = normalizeSourceUrl(analysis.sourceUrl);
          if (!norm) continue;
          const row = buildUpdateRowFromAnalysis(analysis);
          if (APPLY) {
            const libResult = await client.query(`
              UPDATE t_trend_spotter_library
              SET video_url = $1, visual_description = $2, text_overlay_description = $3, audio_description = $4,
                  most_distinct_thing = $5, apify_hashtags = $6, apify_caption = $7, apify_music_name = $8,
                  apify_music_author = $9, apify_author_username = $10, apify_likes = $11, apify_comments = $12,
                  apify_shares = $13, apify_views = $14, apify_posted_date = $15, apify_metadata = $16, updated_at = NOW()
              WHERE RTRIM(REGEXP_REPLACE(source_url, '\\?.*$', ''), '/') = $17
            `, [
              row.library.video_url,
              row.library.visual_description,
              row.library.text_overlay_description,
              row.library.audio_description,
              row.library.most_distinct_thing,
              row.library.apify_hashtags,
              row.library.apify_caption,
              row.library.apify_music_name,
              row.library.apify_music_author,
              row.library.apify_author_username,
              row.library.apify_likes,
              row.library.apify_comments,
              row.library.apify_shares,
              row.library.apify_views,
              row.library.apify_posted_date,
              row.library.apify_metadata,
              norm
            ]);
            const vidResult = await client.query(`
              UPDATE t_trend_spotter_videos
              SET video_url = $1, visual_description = $2, text_overlay_description = $3, audio_description = $4,
                  most_distinct_thing = $5, apify_hashtags = $6, apify_caption = $7, apify_music_name = $8,
                  apify_music_author = $9, apify_author_username = $10, apify_likes = $11, apify_comments = $12,
                  apify_shares = $13, apify_views = $14, apify_metadata = $15
              WHERE RTRIM(REGEXP_REPLACE(source_url, '\\?.*$', ''), '/') = $16
            `, [
              row.videos.video_url,
              row.videos.visual_description,
              row.videos.text_overlay_description,
              row.videos.audio_description,
              row.videos.most_distinct_thing,
              row.videos.apify_hashtags,
              row.videos.apify_caption,
              row.videos.apify_music_name,
              row.videos.apify_music_author,
              row.videos.apify_author_username,
              row.videos.apify_likes,
              row.videos.apify_comments,
              row.videos.apify_shares,
              row.videos.apify_views,
              row.videos.apify_metadata,
              norm
            ]);
            libUpdated += libResult.rowCount || 0;
            vidUpdated += vidResult.rowCount || 0;
          } else {
            const libCount = (await client.query(
              `SELECT COUNT(*) AS c FROM t_trend_spotter_library WHERE RTRIM(REGEXP_REPLACE(source_url, '\\?.*$', ''), '/') = $1`,
              [norm]
            )).rows[0].c;
            const vidCount = (await client.query(
              `SELECT COUNT(*) AS c FROM t_trend_spotter_videos WHERE RTRIM(REGEXP_REPLACE(source_url, '\\?.*$', ''), '/') = $1`,
              [norm]
            )).rows[0].c;
            libUpdated += parseInt(libCount, 10);
            vidUpdated += parseInt(vidCount, 10);
          }
        }
        if (analyses.length < batch.length) {
          failed += (batch.length - analyses.length);
        }
      } catch (err) {
        console.error(`  Batch ${batchNum} error:`, err.message);
        failed += batch.length;
      }
    }

    console.log('\n--- Summary ---');
    console.log(`Library rows ${APPLY ? 'updated' : 'that would be updated'}: ${libUpdated}`);
    console.log(`Videos rows ${APPLY ? 'updated' : 'that would be updated'}: ${vidUpdated}`);
    if (failed > 0) console.log(`URLs failed or skipped: ${failed}`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
