#!/usr/bin/env node
/**
 * Test script: fetch latest 10 videos from a TikTok profile via Apify and print
 * engagement data in a table (ranked by impression), plus total impression.
 * Optionally dump first item JSON for reference.
 *
 * Usage:
 *   node scripts/test-fetch-tiktok-profile.js [handle]
 *   node scripts/test-fetch-tiktok-profile.js examplebrand
 *   node scripts/test-fetch-tiktok-profile.js examplebrand --json
 *
 * With --json: print full JSON of first item to stdout (for reference).
 */

require('dotenv').config();
const { fetchTiktokProfileVideos } = require('./tiktok-profile-fetch');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const showJson = process.argv.includes('--json');
const handle = args[0] || 'examplebrand';

function formatNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}

async function run() {
  console.log('TikTok profile fetch test');
  console.log('Handle:', handle);
  console.log('');

  const { videos: rows, totalImpression } = await fetchTiktokProfileVideos(handle);

  if (rows.length === 0) {
    console.log('No items returned from Apify.');
    process.exit(1);
  }

  if (showJson) {
    const { ApifyClient } = require('apify-client');
    const apifyClient = new ApifyClient({ token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN });
    const TIKTOK_PROFILE_ACTOR_ID = process.env.APIFY_TIKTOK_PROFILE_ACTOR_ID || 'OtzYfK1ndEGdwWFKQ';
    const runResult = await apifyClient.actor(TIKTOK_PROFILE_ACTOR_ID).call({
      excludePinnedPosts: false,
      profiles: [handle.replace(/^@/, '')],
      resultsPerPage: 10,
      shouldDownloadCovers: false,
      shouldDownloadSlideshowImages: false,
      shouldDownloadSubtitles: false,
      shouldDownloadVideos: false
    });
    const { items } = await apifyClient.dataset(runResult.defaultDatasetId).listItems();
    console.log(JSON.stringify(items[0] ?? {}, null, 2));
    return;
  }

  console.log('--- Ranked by impression (latest 10) ---\n');
  console.log(
    'Rank  Impression  Likes    Comments  Shares   Posted       Caption (truncated)'
  );
  console.log(
    '----  ----------  ------   --------  ------   -----------  --------------------'
  );
  for (const r of rows) {
    const date = r.postedAt ? r.postedAt.slice(0, 10) : '—';
    const cap = (r.desc || '—').replace(/\s+/g, ' ').slice(0, 40);
    console.log(
      `${String(r.rank).padStart(4)}  ${formatNum(r.impression).padStart(10)}  ${formatNum(r.likes).padStart(6)}   ${formatNum(r.comments).padStart(8)}  ${formatNum(r.shares).padStart(6)}   ${date}  ${cap}`
    );
  }
  console.log('');
  console.log('Total impression (sum of 10 videos):', formatNum(totalImpression));
  console.log('Video count:', rows.length);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
