#!/usr/bin/env node
/**
 * Fix swapped video_url for library rows 424 and 426.
 *
 * Observed mismatch:
 * - 424: source_url @_pipokinhas/video/7587498271816387895 but video_url points to ...7596726487751871762.mp4 (viltis)
 * - 426: source_url @viltis_nobrakes/video/7596726487751871762 but video_url points to ...7587498271816387895.mp4 (pipokinha)
 * So video_url for 424 and 426 are swapped. This script swaps them back.
 *
 * Usage: node scripts/fix-library-video-url-swap-424-426.js [--apply]
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const APPLY = process.argv.includes('--apply');

function videoIdFromSourceUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const m = url.match(/\/video\/(\d+)/);
  return m ? m[1] : null;
}

function videoIdFromVideoUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const m = url.match(/-(\d+)\.mp4$/);
  return m ? m[1] : null;
}

async function run() {
  const client = await pool.connect();
  try {
    const ids = [424, 425, 426];
    const res = await client.query(
      `SELECT id, user_id, source_url, video_url, platform FROM t_trend_spotter_library WHERE id = ANY($1) ORDER BY id`,
      [ids]
    );

    if (res.rows.length < 2) {
      console.log('Expected at least rows 424 and 426. Found:', res.rows.length);
      return;
    }

    const byId = {};
    for (const row of res.rows) {
      byId[row.id] = row;
      const srcId = videoIdFromSourceUrl(row.source_url);
      const urlId = videoIdFromVideoUrl(row.video_url);
      const match = srcId && urlId && srcId === urlId ? 'OK' : 'MISMATCH';
      console.log(`id=${row.id} user=${row.user_id} source_video_id=${srcId} video_url_ends_with=${urlId} ${match}`);
      console.log(`  source_url=${row.source_url}`);
      console.log(`  video_url=${row.video_url}`);
    }

    const row424 = byId[424];
    const row426 = byId[426];
    if (!row424 || !row426) {
      console.log('Missing row 424 or 426.');
      return;
    }

    const id424 = videoIdFromSourceUrl(row424.source_url); // 7587498271816387895
    const id426 = videoIdFromSourceUrl(row426.source_url);  // 7596726487751871762
    const url424Current = videoIdFromVideoUrl(row424.video_url);
    const url426Current = videoIdFromVideoUrl(row426.video_url);

    if (id424 === url426Current && id426 === url424Current) {
      console.log('\nConfirmed: video_url values are swapped (424 has 426\'s video, 426 has 424\'s).');
      console.log('Swapping: set 424.video_url = current 426.video_url, 426.video_url = current 424.video_url');
      if (APPLY) {
        await client.query('BEGIN');
        await client.query(
          `UPDATE t_trend_spotter_library SET video_url = $1, updated_at = NOW() WHERE id = 424`,
          [row426.video_url]
        );
        await client.query(
          `UPDATE t_trend_spotter_library SET video_url = $1, updated_at = NOW() WHERE id = 426`,
          [row424.video_url]
        );
        await client.query('COMMIT');
        console.log('Done. Swapped video_url for 424 and 426.');
      } else {
        console.log('Dry run. Run with --apply to apply.');
      }
    } else {
      console.log('\nUnexpected state. No swap performed.');
      console.log('424 source_id=', id424, '424 video_url_id=', url424Current);
      console.log('426 source_id=', id426, '426 video_url_id=', url426Current);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
