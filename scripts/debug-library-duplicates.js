#!/usr/bin/env node
/**
 * Debug why the library UI shows two entries for the same video.
 * Lists all library rows for a user and finds duplicates by normalized source_url.
 * Usage: node scripts/debug-library-duplicates.js [userId]
 *        node scripts/debug-library-duplicates.js info@showstop.ai
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

function normalizeSourceUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

async function main() {
  const userId = (process.argv[2] || 'info@showstop.ai').trim();
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      `SELECT id, source_url, apify_author_username, apify_views, apify_likes, created_at
       FROM t_trend_spotter_library
       WHERE user_id = $1
       ORDER BY id`,
      [userId]
    );
    console.log(`\nLibrary rows for user_id = "${userId}": ${rows.length} total\n`);
    if (rows.length === 0) {
      console.log('No rows found.');
      return;
    }
    // List all
    console.log('All rows:');
    console.log('id\t\tsource_url (truncated)\t\tauthor\t\tviews\tlikes');
    rows.forEach((r) => {
      const url = (r.source_url || '').length > 50 ? (r.source_url || '').slice(0, 47) + '...' : (r.source_url || '');
      console.log(`${r.id}\t\t${url}\t\t${r.apify_author_username || '-'}\t\t${r.apify_views ?? '-'}\t${r.apify_likes ?? '-'}`);
    });
    // Find duplicates by normalized URL
    const byNormalized = new Map();
    rows.forEach((r) => {
      const key = normalizeSourceUrl(r.source_url);
      if (!byNormalized.has(key)) byNormalized.set(key, []);
      byNormalized.get(key).push(r);
    });
    const duplicates = [...byNormalized.entries()].filter(([, arr]) => arr.length > 1);
    if (duplicates.length > 0) {
      console.log('\n--- Duplicates (same normalized source_url) ---');
      duplicates.forEach(([normUrl, arr]) => {
        console.log(`\nNormalized URL: ${normUrl}`);
        arr.forEach((r) => {
          console.log(`  id=${r.id} source_url=${r.source_url} author=${r.apify_author_username} views=${r.apify_views} likes=${r.apify_likes}`);
        });
      });
    } else {
      console.log('\nNo duplicate normalized URLs found. Each row has a unique source_url (after normalizing).');
      console.log('If the UI still shows 2 entries, the duplicate may come from:');
      console.log('  - Pagination appending the same page twice (client bug)');
      console.log('  - Sample videos + library both including the same video');
    }
  } finally {
    client.release();
    pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
