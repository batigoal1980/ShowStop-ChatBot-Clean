#!/usr/bin/env node
/**
 * Debug why weekly digest email might show empty thumbnails.
 * Runs the same logic as getFullDigestForEmail and logs cover sources.
 * Usage: node scripts/debug-email-covers.js
 */
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
});

async function main() {
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  startDate.setHours(0, 0, 0, 0);

  console.log('--- 1. Covers table stats ---');
  const coverCount = await pool.query('SELECT COUNT(*) as n FROM t_trend_spotter_video_covers');
  console.log('t_trend_spotter_video_covers row count:', coverCount.rows[0].n);
  const sampleCovers = await pool.query('SELECT source_url, cover_s3_url, LEFT(cover_url, 60) as cover_url_preview FROM t_trend_spotter_video_covers LIMIT 3');
  console.log('Sample covers source_url (first 80 chars):');
  sampleCovers.rows.forEach((r, i) => console.log(`  ${i + 1}. ${(r.source_url || '').slice(0, 80)} | s3: ${r.cover_s3_url ? 'yes' : 'no'} | cover: ${r.cover_url_preview || 'null'}...`));

  console.log('\n--- 2. Approved trends in last 7 days (digest scope) ---');
  const trendsQuery = `
    SELECT t.id, t.trend_name
    FROM t_trend_spotter_templates t
    WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
    ORDER BY t.created_at DESC
  `;
  const trendsResult = await pool.query(trendsQuery, [startDate, endDate]);
  console.log('Trends count:', trendsResult.rows.length);
  if (trendsResult.rows.length === 0) {
    console.log('No approved trends in period — email would show no trend cards.');
    pool.end();
    return;
  }

  console.log('\n--- 3. Top videos per trend + cover JOIN result ---');
  for (const row of trendsResult.rows.slice(0, 5)) {
    const topVideosResult = await pool.query(`
      SELECT l.id, l.source_url, l.video_url,
        c.cover_s3_url,
        c.cover_url as cover_table_url,
        (c.source_url IS NOT NULL) as cover_row_matched
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      LEFT JOIN t_trend_spotter_video_covers c ON l.source_url = c.source_url
      WHERE vt.trend_id = $1 AND l.video_url IS NOT NULL AND l.video_url != ''
      ORDER BY COALESCE((l.apify_metadata->>'playCount')::bigint, (l.apify_metadata->>'videoPlayCount')::bigint, l.apify_views, 0) DESC
      LIMIT 3
    `, [row.id]);
    console.log(`\nTrend: ${row.trend_name} (id=${row.id}) — ${topVideosResult.rows.length} top video(s)`);
    for (const v of topVideosResult.rows) {
      const src = (v.source_url || '').slice(0, 70);
      console.log(`  lib id=${v.id} source_url=${src}...`);
      console.log(`    cover_row_matched=${v.cover_row_matched} cover_s3_url=${v.cover_s3_url ? 'SET' : 'null'} cover_table_url=${v.cover_table_url ? 'SET' : 'null'}`);
    }
  }

  console.log('\n--- 4. Check: do digest library source_urls exist in covers? ---');
  const libUrls = await pool.query(`
    SELECT DISTINCT l.source_url
    FROM t_trend_spotter_library l
    INNER JOIN t_video_trends vt ON l.id = vt.video_id
    INNER JOIN t_trend_spotter_templates t ON vt.trend_id = t.id
    WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
    AND l.video_url IS NOT NULL AND l.video_url != ''
    LIMIT 20
  `, [startDate, endDate]);
  let inCovers = 0;
  for (const u of libUrls.rows) {
    const r = await pool.query('SELECT 1 FROM t_trend_spotter_video_covers WHERE source_url = $1', [u.source_url]);
    if (r.rows.length) inCovers++;
  }
  console.log(`Sample of library source_urls in digest: ${libUrls.rows.length}. How many exist in covers (exact match): ${inCovers}`);

  if (inCovers === 0 && libUrls.rows.length > 0) {
    console.log('\n--- 5. Compare first library source_url vs first cover source_url (exact bytes) ---');
    const libUrl = libUrls.rows[0].source_url;
    const coverRow = await pool.query('SELECT source_url FROM t_trend_spotter_video_covers LIMIT 1');
    const coverUrl = coverRow.rows[0]?.source_url;
    console.log('Library source_url length:', libUrl?.length, '| repr:', JSON.stringify(libUrl?.slice(0, 80)));
    console.log('Cover  source_url length:', coverUrl?.length, '| repr:', JSON.stringify(coverUrl?.slice(0, 80)));
    console.log('Equal?', libUrl === coverUrl);
  }

  pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
