#!/usr/bin/env node
/**
 * Find and fix videos where video_baseline_impressions.views is inflated (much higher than
 * current apify_views or latest snapshot). Sets baseline to current library values for those.
 * Usage: node scripts/fix-inflated-baselines.js [--dry-run]
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const DRY_RUN = process.argv.includes('--dry-run');

async function run() {
  const client = await pool.connect();
  try {
    const { rows } = await client.query(`
      SELECT b.video_id, l.apify_author_username,
             b.views AS baseline_views, l.apify_views,
             (SELECT s.views FROM video_impression_snapshots s WHERE s.video_id = b.video_id ORDER BY s.snapshot_date DESC LIMIT 1) AS latest_snap
      FROM video_baseline_impressions b
      JOIN t_trend_spotter_library l ON l.id = b.video_id
      WHERE b.views IS NOT NULL AND b.views > 0
    `);

    const inflated = [];
    for (const r of rows) {
      const base = parseInt(r.baseline_views, 10) || 0;
      const apify = r.apify_views != null ? parseInt(r.apify_views, 10) : 0;
      const snap = r.latest_snap != null ? parseInt(r.latest_snap, 10) : null;
      const current = Math.max(apify, snap || 0);
      if (current > 0 && base > current * 2) {
        inflated.push({
          video_id: r.video_id,
          username: r.apify_author_username,
          baseline_views: base,
          current
        });
      }
    }

    if (inflated.length === 0) {
      console.log('No inflated baselines found (baseline <= 2x current for all).');
      return;
    }

    console.log('Found', inflated.length, 'video(s) with baseline > 2x current:\n');
    for (const v of inflated) {
      console.log('  ', v.video_id, (v.username || '').padEnd(20), 'baseline:', (v.baseline_views / 1e6).toFixed(1) + 'M', '-> current:', (v.current / 1e6).toFixed(2) + 'M');
    }

    if (DRY_RUN) {
      console.log('\n[--dry-run] No updates applied.');
      return;
    }

    let fixed = 0;
    for (const v of inflated) {
      const lib = await client.query(
        'SELECT apify_views, apify_likes, apify_comments, apify_shares FROM t_trend_spotter_library WHERE id = $1',
        [v.video_id]
      );
      if (lib.rows.length === 0) continue;
      const r = lib.rows[0];
      await client.query(`
        UPDATE video_baseline_impressions
        SET views = $1, likes = $2, comments = $3, shares = $4, recorded_at = NOW()
        WHERE video_id = $5
      `, [parseInt(r.apify_views, 10) || 0, parseInt(r.apify_likes, 10) || 0, parseInt(r.apify_comments, 10) || 0, parseInt(r.apify_shares, 10) || 0, v.video_id]);
      fixed++;
    }
    console.log('\nUpdated', fixed, 'baseline row(s).');
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
