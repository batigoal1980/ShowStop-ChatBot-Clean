#!/usr/bin/env node
/**
 * Debug baseline_views for a trend's videos (same query as GET /trends/:id/videos).
 * Usage: node scripts/debug-trend-videos-baseline.js "Price Tag"
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

async function main() {
  const nameArg = process.argv.slice(2).join(' ').trim() || 'Price Tag';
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
    const trendId = trend.id;
    console.log('Trend:', trendId, '|', trend.trend_name);
    console.log('');

    // 1) Raw video_baseline_impressions for these videos
    const videoIdsRes = await client.query(
      `SELECT l.id FROM t_video_trends vt JOIN t_trend_spotter_library l ON l.id = vt.video_id WHERE vt.trend_id = $1`,
      [trendId]
    );
    const videoIds = videoIdsRes.rows.map((r) => r.id);
    if (videoIds.length === 0) {
      console.log('No videos in trend.');
      return;
    }

    const baselineRows = await client.query(
      `SELECT video_id, views, recorded_at FROM video_baseline_impressions WHERE video_id = ANY($1::int[])`,
      [videoIds]
    );
    console.log('video_baseline_impressions:');
    for (const r of baselineRows.rows) {
      console.log('  video_id', r.video_id, '| views', r.views, '|', r.recorded_at);
    }
    if (baselineRows.rows.length === 0) {
      console.log('  (no rows)');
    }
    console.log('');

    // 2) Exact query used by GET /trends/:id/videos
    const query = `
      WITH snap AS (
        SELECT video_id, snapshot_date, views,
          LAG(views) OVER (PARTITION BY video_id ORDER BY snapshot_date DESC) AS prev_views
        FROM video_impression_snapshots
      ),
      video_current AS (
        SELECT DISTINCT ON (video_id) video_id,
          COALESCE(NULLIF(views, 0), prev_views)::bigint AS current_views
        FROM snap
        ORDER BY video_id, snapshot_date DESC
      )
      SELECT 
        l.id,
        l.apify_author_username,
        b.views AS baseline_views,
        GREATEST(COALESCE(vc.current_views, 0), COALESCE(b.views, 0), COALESCE(l.apify_views, 0))::bigint AS current_snapshot_views
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      LEFT JOIN video_baseline_impressions b ON b.video_id = l.id
      LEFT JOIN video_current vc ON vc.video_id = l.id
      WHERE vt.trend_id = $1
      ORDER BY l.created_at DESC
    `;
    const result = await pool.query(query, [trendId]);
    console.log('GET /trends/:id/videos result (baseline_views, current_snapshot_views):');
    let sumBaseline = 0;
    let sumCurrent = 0;
    for (const row of result.rows) {
      const b = row.baseline_views != null ? parseInt(row.baseline_views, 10) : 0;
      const c = row.current_snapshot_views != null ? parseInt(row.current_snapshot_views, 10) : 0;
      sumBaseline += b;
      sumCurrent += c;
      console.log('  ', row.id, (row.apify_author_username || '').padEnd(20), 'baseline_views:', row.baseline_views, '-> current:', row.current_snapshot_views);
    }
    console.log('');
    console.log('Sum baseline:', sumBaseline, '| Sum current:', sumCurrent);
    if (sumBaseline === 0 && baselineRows.rows.length > 0) {
      console.log('ERROR: baseline_views in query result are 0 but video_baseline_impressions has rows. Check column alias / l.*.');
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
