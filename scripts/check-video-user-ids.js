require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function checkVideoUserIds() {
  const client = await pool.connect();
  try {
    console.log('🔍 Checking videos in database...\n');

    // Get all videos with their user IDs
    const result = await client.query(`
      SELECT id, user_id, source_url, platform, created_at, apify_author_username
      FROM t_trend_spotter_library
      ORDER BY created_at DESC
      LIMIT 10
    `);

    if (result.rows.length === 0) {
      console.log('❌ No videos found in database');
      return;
    }

    console.log(`📊 Found ${result.rows.length} most recent videos:\n`);
    result.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ID: ${video.id}`);
      console.log(`     User ID: ${video.user_id}`);
      console.log(`     URL: ${video.source_url}`);
      console.log(`     Platform: ${video.platform}`);
      console.log(`     Creator: ${video.apify_author_username || 'Unknown'}`);
      console.log(`     Created: ${video.created_at}`);
      console.log('');
    });

    // Count by user_id
    const countResult = await client.query(`
      SELECT user_id, COUNT(*) as count
      FROM t_trend_spotter_library
      GROUP BY user_id
      ORDER BY count DESC
    `);

    console.log('\n📊 Videos by User ID:\n');
    countResult.rows.forEach(row => {
      console.log(`  ${row.user_id}: ${row.count} video(s)`);
    });

  } catch (error) {
    console.error('❌ Error checking videos:', error.message);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

checkVideoUserIds()
  .then(() => {
    console.log('\n✅ Script completed successfully');
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Script failed:', err);
    process.exit(1);
  });




