require('dotenv').config();
const { Pool } = require('pg');
const path = require('path');
const { processTrendSpotterUrls } = require(path.join(__dirname, 'process-trend-spotter-urls.js'));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function refreshInstagramVideos() {
  const client = await pool.connect();
  try {
    console.log('🔍 Finding Instagram videos in library...\n');

    // Find all Instagram videos
    const result = await client.query(`
      SELECT id, source_url, platform, apify_author_username, apify_likes, apify_comments, apify_shares, apify_views
      FROM t_trend_spotter_library
      WHERE platform = 'instagram'
      ORDER BY created_at DESC
    `);

    if (result.rows.length === 0) {
      console.log('❌ No Instagram videos found in library');
      return;
    }

    console.log(`📊 Found ${result.rows.length} Instagram video(s):\n`);
    result.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ID: ${video.id}`);
      console.log(`     URL: ${video.source_url}`);
      console.log(`     Creator: ${video.apify_author_username || 'Unknown'}`);
      console.log(`     Stats: ${video.apify_likes || 0} likes, ${video.apify_comments || 0} comments, ${video.apify_shares || 0} shares, ${video.apify_views || 0} views`);
      console.log('');
    });

    // Extract URLs
    const urls = result.rows.map(v => v.source_url);
    const userId = result.rows[0]?.user_id || 'anonymous';

    console.log(`\n🔄 Refreshing ${urls.length} Instagram video(s) with updated Apify extraction...\n`);
    console.log('   This will re-download metadata from Apify and update the database.\n');

    // Process URLs - this will update existing records via ON CONFLICT
    const processResult = await processTrendSpotterUrls(urls, userId, true); // true = add to library

    console.log(`\n✅ Successfully refreshed ${urls.length} Instagram video(s)!`);
    console.log(`   Updated metadata should now include correct likes, comments, shares, and views.\n`);

    // Verify the update
    console.log('📊 Verifying updated stats...\n');
    const verifyResult = await client.query(`
      SELECT id, source_url, apify_author_username, apify_likes, apify_comments, apify_shares, apify_views
      FROM t_trend_spotter_library
      WHERE platform = 'instagram'
      ORDER BY updated_at DESC
      LIMIT ${urls.length}
    `);

    verifyResult.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ${video.source_url}`);
      console.log(`     Creator: ${video.apify_author_username || 'Unknown'}`);
      console.log(`     Stats: ${video.apify_likes || 0} likes, ${video.apify_comments || 0} comments, ${video.apify_shares || 0} shares, ${video.apify_views || 0} views`);
      console.log('');
    });

  } catch (error) {
    console.error('❌ Error refreshing Instagram videos:', error.message);
    console.error(error.stack);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the script
refreshInstagramVideos()
  .then(() => {
    console.log('✅ Script completed successfully');
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Script failed:', err);
    process.exit(1);
  });

