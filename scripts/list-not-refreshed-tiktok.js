#!/usr/bin/env node
/**
 * List TikTok videos that have the oldest updated_at (not yet refreshed in a recent run).
 * Use this after interrupting refresh-all-videos-apify-gemini.js to find which URLs still need refresh.
 *
 * Usage: node scripts/list-not-refreshed-tiktok.js [N]
 *   N = number of oldest URLs to list (default 30).
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const N = Math.max(1, parseInt(process.argv[2], 10) || 30);

async function run() {
  const client = await pool.connect();
  try {
    // Per source_url, use the minimum updated_at (library drives refresh)
    const res = await client.query(
      `SELECT source_url, MIN(l.updated_at) AS updated_at
       FROM t_trend_spotter_library l
       WHERE l.source_url IS NOT NULL AND l.source_url != '' AND l.source_url LIKE '%tiktok.com%'
       GROUP BY l.source_url
       ORDER BY MIN(l.updated_at) ASC
       LIMIT $1`,
      [N]
    );
    const rows = res.rows;
    console.log(`Oldest ${rows.length} TikTok source_urls by updated_at (not yet refreshed in latest run):\n`);
    rows.forEach((r, i) => {
      console.log(`${i + 1}. ${r.updated_at}  ${r.source_url}`);
    });
    console.log(`\nTo refresh only these ${rows.length} URLs, run:`);
    console.log(`  node scripts/refresh-all-videos-apify-gemini.js --apply --oldest=${rows.length}`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
