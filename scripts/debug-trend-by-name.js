#!/usr/bin/env node
/**
 * Debug a trend by name: list videos, library apify_views (baseline), latest snapshot (current), and totals.
 * Usage: node scripts/debug-trend-by-name.js "Price Tag"
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

async function main() {
  const nameArg = process.argv.slice(2).join(' ').trim();
  if (!nameArg) {
    console.error('Usage: node scripts/debug-trend-by-name.js "<trend name or part of it>"');
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    const trendRes = await client.query(
      `SELECT id, trend_name FROM t_trend_spotter_templates WHERE trend_name ILIKE $1`,
      ['%' + nameArg + '%']
    );
    if (trendRes.rows.length === 0) {
      console.error('No trend found for:', nameArg);
      process.exit(1);
    }
    const trend = trendRes.rows[0];
    console.log('Trend:', trend.id, '|', trend.trend_name);
    console.log('');

    const videosRes = await client.query(
      `SELECT l.id AS video_id, l.apify_author_username, l.apify_views,
              (l.apify_metadata->>'playCount')::bigint AS meta_play_count
       FROM t_video_trends vt
       JOIN t_trend_spotter_library l ON l.id = vt.video_id
       WHERE vt.trend_id = $1
       ORDER BY l.id`,
      [trend.id]
    );

    const videoIds = videosRes.rows.map((r) => r.video_id);
    if (videoIds.length === 0) {
      console.log('No videos in this trend.');
      return;
    }

    const latestSnap = await client.query(
      `SELECT DISTINCT ON (video_id) video_id, views AS snapshot_views, snapshot_date
       FROM video_impression_snapshots
       WHERE video_id = ANY($1::int[])
       ORDER BY video_id, snapshot_date DESC`,
      [videoIds]
    );
    const snapMap = new Map(latestSnap.rows.map((r) => [r.video_id, { views: parseInt(r.snapshot_views, 10), date: r.snapshot_date }]));

    let sumBaseline = 0;
    let sumCurrent = 0;

    console.log('Video ID | @creator       | apify_views (baseline) | snapshot (current) | source');
    console.log('-'.repeat(85));

    for (const row of videosRes.rows) {
      const vid = row.video_id;
      const baseline = row.apify_views != null ? parseInt(row.apify_views, 10) : (row.meta_play_count != null ? row.meta_play_count : 0);
      const cur = snapMap.get(vid);
      const current = cur ? cur.views : (row.apify_views != null ? parseInt(row.apify_views, 10) : 0);
      sumBaseline += baseline;
      sumCurrent += current;
      const creator = (row.apify_author_username || '').slice(0, 14).padEnd(14);
      const src = cur ? `snapshot ${cur.date}` : 'library';
      console.log(`${String(vid).padEnd(8)} | ${creator} | ${String(baseline).padStart(21)} | ${String(current).padStart(17)} | ${src}`);
    }

    console.log('-'.repeat(85));
    console.log('TOTAL (what API should use)');
    console.log('  baseline (library apify_views):', sumBaseline, '=', (sumBaseline / 1e6).toFixed(1) + 'M');
    console.log('  current (latest snapshot):      ', sumCurrent, '=', (sumCurrent / 1e6).toFixed(1) + 'M');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
