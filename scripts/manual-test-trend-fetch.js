#!/usr/bin/env node
/**
 * Manual test: run trend video impression fetch (Apify only, optional DB write).
 *
 * Usage:
 *   node scripts/manual-test-trend-fetch.js              # dry run: fetch Apify, print results, no DB write
 *   node scripts/manual-test-trend-fetch.js --write     # fetch Apify and write to DB (same as cron)
 */

require('dotenv').config();
const { Pool } = require('pg');
const { downloadVideosWithApify, getEngagementFromApifyItem } = require('./process-trend-spotter-urls.js');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const doWrite = process.argv.includes('--write');

function getTodayPSTDate() {
  const pst = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const y = pst.getFullYear();
  const m = String(pst.getMonth() + 1).padStart(2, '0');
  const d = String(pst.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function run() {
  console.log('Manual test: trend video impression fetch');
  console.log('Mode:', doWrite ? 'fetch + write to DB' : 'dry run (fetch only, no DB write)\n');

  const client = await pool.connect();
  const snapshotDate = getTodayPSTDate();

  try {
    const { rows } = await client.query(`
      SELECT DISTINCT l.id AS video_id, l.source_url
      FROM t_video_trends vt
      JOIN t_trend_spotter_library l ON vt.video_id = l.id
      WHERE l.source_url IS NOT NULL AND l.source_url != ''
      LIMIT 5
    `);

    if (rows.length === 0) {
      console.log('No trend videos found in DB. Add some trends with videos first.');
      return;
    }

    const urlToVideoIds = new Map();
    rows.forEach((r) => {
      const url = r.source_url;
      if (!urlToVideoIds.has(url)) urlToVideoIds.set(url, []);
      urlToVideoIds.get(url).push(r.video_id);
    });
    const uniqueUrls = [...urlToVideoIds.keys()];
    console.log(`Fetching Apify for ${uniqueUrls.length} URL(s):`);
    uniqueUrls.forEach((u) => console.log('  -', u));
    console.log('');

    const results = await downloadVideosWithApify(uniqueUrls);

    let updated = 0;
    let snapshots = 0;
    for (const r of results) {
      if (!r || !r.sourceUrl) {
        console.log('  (no result for a URL)');
        continue;
      }
      const videoIds = urlToVideoIds.get(r.sourceUrl) || [];
      const { views, likes, comments, shares } = getEngagementFromApifyItem(r.metadata);
      console.log(`  ${r.sourceUrl}`);
      console.log(`    -> views: ${views}, likes: ${likes}, comments: ${comments}, shares: ${shares}`);
      console.log(`    -> video_ids: ${videoIds.join(', ')}`);

      if (doWrite && videoIds.length) {
        for (const videoId of videoIds) {
          await client.query(`
            UPDATE t_trend_spotter_library
            SET apify_views = $1, apify_likes = $2, apify_comments = $3, apify_shares = $4, updated_at = NOW()
            WHERE id = $5
          `, [views, likes, comments, shares, videoId]);
          updated++;
          await client.query(`
            INSERT INTO video_impression_snapshots (video_id, snapshot_date, views, likes, comments, shares)
            VALUES ($1, $2::date, $3, $4, $5, $6)
            ON CONFLICT (video_id, snapshot_date) DO UPDATE SET
              views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments, shares = EXCLUDED.shares
          `, [videoId, snapshotDate, views, likes, comments, shares]);
          snapshots++;
        }
      }
    }

    if (doWrite) {
      console.log(`\nWrote: ${updated} library updates, ${snapshots} snapshot rows for ${snapshotDate}`);
    } else {
      console.log('\nDry run complete. Run with --write to persist to DB.');
    }
  } finally {
    client.release();
    await pool.end();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Error:', err);
    process.exit(1);
  });
