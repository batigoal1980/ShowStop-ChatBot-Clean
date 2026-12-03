#!/usr/bin/env node
/**
 * Restore source_url and video_url from apify_metadata.
 * TikTok: source_url from webVideoUrl, video_url from mediaUrls.
 * Instagram/other: source_url from postUrl/postURL/url/shareUrl/... or built from id; video_url from videoUrl/webVideoUrl/...
 * Usage: node scripts/restore-source-url-from-apify-metadata.js [--apply]
 *   Without --apply: dry run (log what would be updated).
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const APPLY = process.argv.includes('--apply');

function isPostUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim();
  return (
    (u.includes('tiktok.com') && (u.includes('/video/') || u.includes('/@'))) ||
    (u.includes('instagram.com') && (u.includes('/reel/') || u.includes('/p/') || u.includes('/tv/')))
  );
}

function isTikTokMeta(meta) {
  if (!meta || typeof meta !== 'object') return false;
  const w = meta.webVideoUrl || meta.webVideoURL;
  if (w && typeof w === 'string' && w.includes('tiktok.com')) return true;
  const author = meta.authorMeta || meta.author;
  return !!(author?.uniqueId || author?.unique_id || meta.uniqueId);
}

function extractSourceUrl(meta) {
  if (!meta || typeof meta !== 'object') return null;
  // TikTok: source_url from webVideoUrl
  if (isTikTokMeta(meta)) {
    const w = meta.webVideoUrl ?? meta.webVideoURL;
    if (w) {
      const s = typeof w === 'string' ? w.trim() : String(w);
      if (isPostUrl(s)) return s.replace(/\?.*$/, '').replace(/\/+$/, '');
    }
  }
  // Non-TikTok / fallback: post URL candidates then build TikTok URL
  const candidates = [
    meta.postUrl,
    meta.postURL,
    meta.url,
    meta.shareUrl,
    meta.webUrl,
    meta.directUrl,
    meta.direct_url,
    meta.web_url
  ].filter(Boolean);
  for (const u of candidates) {
    const s = typeof u === 'string' ? u.trim() : String(u);
    if (isPostUrl(s)) return s.replace(/\?.*$/, '').replace(/\/+$/, '');
  }
  // Build TikTok URL from authorMeta + id
  const author = meta.authorMeta || meta.author;
  const uniqueId = author?.uniqueId || author?.unique_id || meta.uniqueId;
  const vid = meta.id ?? meta.videoId ?? meta.video_id;
  if (uniqueId && vid != null) {
    const idStr = String(vid).replace(/\D/g, '');
    if (idStr.length >= 15) return `https://www.tiktok.com/@${uniqueId}/video/${idStr}`;
  }
  return null;
}

function extractVideoUrl(meta) {
  if (!meta || typeof meta !== 'object') return null;
  // TikTok: video_url from mediaUrls
  if (isTikTokMeta(meta)) {
    const m = meta.mediaUrls;
    const u = Array.isArray(m) ? m[0] : m;
    if (u) return typeof u === 'string' ? u.trim() : String(u);
    return null;
  }
  // Non-TikTok: existing fallback order
  const u =
    meta.videoUrl ?? meta.video_url ?? meta.webVideoUrl ?? meta.mediaUrls?.[0] ?? meta.downloadUrl ?? meta.videoDownloadUrl;
  return u ? (typeof u === 'string' ? u.trim() : String(u)) : null;
}

async function run() {
  const client = await pool.connect();
  try {
    if (!APPLY) console.log('--- DRY RUN (use --apply to write changes) ---\n');

    // 1) t_trend_spotter_library (unique on user_id, source_url)
    const libRows = (await client.query(
      `SELECT id, user_id, source_url, video_url, apify_metadata FROM t_trend_spotter_library WHERE apify_metadata IS NOT NULL`
    )).rows;

    let libUpdated = 0;
    for (const row of libRows) {
      const meta = typeof row.apify_metadata === 'string' ? JSON.parse(row.apify_metadata) : row.apify_metadata;
      const newSourceUrl = extractSourceUrl(meta);
      const newVideoUrl = extractVideoUrl(meta);
      const norm = (u) => (!u ? '' : u.replace(/\?.*$/, '').replace(/\/+$/, ''));
      const sameSource = newSourceUrl && norm(newSourceUrl) === norm(row.source_url);
      const sameVideo = !newVideoUrl || newVideoUrl === row.video_url;
      if (sameSource && sameVideo) continue;

      if (newSourceUrl || newVideoUrl) {
        console.log(`[library] id=${row.id} current source_url=${(row.source_url || '').slice(0, 60)}...`);
        if (newSourceUrl && !sameSource) console.log(`  -> source_url=${newSourceUrl.slice(0, 70)}...`);
        if (newVideoUrl && !sameVideo) console.log(`  -> video_url=${newVideoUrl.slice(0, 60)}...`);
        if (APPLY && ((newSourceUrl && !sameSource) || (newVideoUrl && !sameVideo))) {
          // Skip source_url update if it would violate unique (user_id, source_url)
          let applySourceUrl = newSourceUrl && !sameSource;
          if (applySourceUrl && row.user_id) {
            const dup = (await client.query(
              `SELECT 1 FROM t_trend_spotter_library WHERE user_id = $1 AND source_url = $2 AND id != $3 LIMIT 1`,
              [row.user_id, newSourceUrl, row.id]
            )).rows[0];
            if (dup) {
              applySourceUrl = false;
              console.log(`  (skip source_url: duplicate user_id+source_url for another row)`);
            }
          }
          const updates = [];
          const params = [];
          let p = 1;
          if (applySourceUrl) {
            updates.push(`source_url = $${p++}`);
            params.push(newSourceUrl);
          }
          if (newVideoUrl && !sameVideo) {
            updates.push(`video_url = COALESCE($${p++}, video_url)`);
            params.push(newVideoUrl);
          }
          if (updates.length === 0) continue;
          params.push(row.id);
          await client.query(
            `UPDATE t_trend_spotter_library SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${p}`,
            params
          );
          libUpdated++;
        }
      }
    }
    console.log(`\nt_trend_spotter_library: ${APPLY ? libUpdated + ' row(s) updated' : 'dry run done'}.`);

    // 2) t_trend_spotter_videos
    const vidRows = (await client.query(
      `SELECT id, template_id, source_url, video_url, apify_metadata FROM t_trend_spotter_videos WHERE apify_metadata IS NOT NULL`
    )).rows;

    let vidUpdated = 0;
    for (const row of vidRows) {
      const meta = typeof row.apify_metadata === 'string' ? JSON.parse(row.apify_metadata) : row.apify_metadata;
      const newSourceUrl = extractSourceUrl(meta);
      const newVideoUrl = extractVideoUrl(meta);
      const norm = (u) => (!u ? '' : u.replace(/\?.*$/, '').replace(/\/+$/, ''));
      const sameSource = newSourceUrl && norm(newSourceUrl) === norm(row.source_url);
      const sameVideo = !newVideoUrl || newVideoUrl === row.video_url;
      if (sameSource && sameVideo) continue;

      if (newSourceUrl || newVideoUrl) {
        console.log(`[t_trend_spotter_videos] id=${row.id} template_id=${row.template_id} current source_url=${(row.source_url || '').slice(0, 50)}...`);
        if (newSourceUrl && !sameSource) console.log(`  -> source_url=${newSourceUrl.slice(0, 70)}...`);
        if (newVideoUrl && !sameVideo) console.log(`  -> video_url=${newVideoUrl.slice(0, 60)}...`);
        if (APPLY && ((newSourceUrl && !sameSource) || (newVideoUrl && !sameVideo))) {
          const updates = [];
          const params = [];
          let p = 1;
          if (newSourceUrl && !sameSource) {
            updates.push(`source_url = $${p++}`);
            params.push(newSourceUrl);
          }
          if (newVideoUrl && !sameVideo) {
            updates.push(`video_url = COALESCE($${p++}, video_url)`);
            params.push(newVideoUrl);
          }
          params.push(row.id);
          await client.query(
            `UPDATE t_trend_spotter_videos SET ${updates.join(', ')} WHERE id = $${p}`,
            params
          );
          vidUpdated++;
        }
      }
    }
    console.log(`t_trend_spotter_videos: ${APPLY ? vidUpdated + ' row(s) updated' : 'dry run done'}.`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
