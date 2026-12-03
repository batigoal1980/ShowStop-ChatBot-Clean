#!/usr/bin/env node
/**
 * Look up a library video by creator handle (and optional caption text) and print entry/current impression.
 * Usage: node scripts/lookup-video-entry-by-author.js <author_handle> [caption_search]
 * Example: node scripts/lookup-video-entry-by-author.js pania.lateal
 *          node scripts/lookup-video-entry-by-author.js pania.lateal "next year"
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

async function main() {
  const author = process.argv[2]?.trim();
  const captionSearch = process.argv[3]?.trim();

  if (!author) {
    console.error('Usage: node scripts/lookup-video-entry-by-author.js <author_handle> [caption_search]');
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    // Match author from apify_author_username or apify_metadata.authorMeta.name / uniqueId
    let query = `
      SELECT l.id, l.source_url, l.apify_author_username, l.apify_caption, l.apify_views,
             l.apify_metadata->>'playCount' AS meta_play_count,
             l.apify_metadata->'authorMeta'->>'name' AS meta_author_name,
             l.apify_metadata->'authorMeta'->>'uniqueId' AS meta_author_unique_id
      FROM t_trend_spotter_library l
      WHERE (
        l.apify_author_username ILIKE $1
        OR l.apify_metadata->'authorMeta'->>'name' ILIKE $1
        OR l.apify_metadata->'authorMeta'->>'uniqueId' ILIKE $1
      )
    `;
    const params = [author];
    if (captionSearch) {
      params.push('%' + captionSearch + '%');
      query += ` AND (l.apify_caption ILIKE $2 OR l.apify_metadata->>'text' ILIKE $2)`;
    }
    query += ` ORDER BY l.id`;

    const r = await client.query(query, params);
    if (r.rows.length === 0) {
      console.log('No library video found for author:', author, captionSearch ? 'caption: ' + captionSearch : '');
      return;
    }

    const videoIds = r.rows.map((row) => row.id);
    const baselineRes = await client.query(
      'SELECT video_id, views, recorded_at FROM video_baseline_impressions WHERE video_id = ANY($1::int[])',
      [videoIds]
    );
    const snapRes = await client.query(
      `SELECT video_id, snapshot_date, views FROM video_impression_snapshots WHERE video_id = ANY($1::int[]) ORDER BY video_id, snapshot_date`,
      [videoIds]
    );

    const baselineByVid = new Map(baselineRes.rows.map((row) => [row.video_id, row]));
    const snapshotsByVid = new Map();
    for (const row of snapRes.rows) {
      if (!snapshotsByVid.has(row.video_id)) snapshotsByVid.set(row.video_id, []);
      snapshotsByVid.get(row.video_id).push(row);
    }

    console.log('Found', r.rows.length, 'video(s) for author:', author);
    console.log('');

    for (const row of r.rows) {
      const vid = row.id;
      const baseline = baselineByVid.get(vid);
      const snaps = snapshotsByVid.get(vid) || [];
      const latestSnap = snaps.length ? snaps[snaps.length - 1] : null;

      console.log('--- Video ID', vid, '---');
      console.log('source_url:', row.source_url);
      console.log('apify_author_username:', row.apify_author_username);
      console.log('apify_caption:', (row.apify_caption || '').slice(0, 80) + (row.apify_caption && row.apify_caption.length > 80 ? '...' : ''));
      console.log('apify_views (library):', row.apify_views);
      console.log('apify_metadata.playCount:', row.meta_play_count);
      console.log('video_baseline_impressions:', baseline ? { views: baseline.views, recorded_at: baseline.recorded_at } : 'no row');
      console.log('video_impression_snapshots:', snaps.length ? snaps.map((s) => ({ date: s.snapshot_date, views: s.views })) : 'no rows');
      console.log('ENTRY (baseline):', baseline ? baseline.views : (row.meta_play_count || row.apify_views || 'N/A'));
      console.log('CURRENT (latest snapshot):', latestSnap ? latestSnap.views : (row.apify_views || row.meta_play_count || 'N/A'));
      console.log('');
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
