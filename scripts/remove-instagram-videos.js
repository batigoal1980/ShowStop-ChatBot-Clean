require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function removeInstagramVideos() {
  const client = await pool.connect();
  try {
    console.log('🔍 Finding Instagram videos in library...\n');

    // First, get count and list of videos to be deleted
    const countResult = await client.query(`
      SELECT COUNT(*) FROM t_trend_spotter_library WHERE platform = 'instagram'
    `);
    const count = parseInt(countResult.rows[0].count);

    if (count === 0) {
      console.log('✅ No Instagram videos found in library');
      return;
    }

    // List videos to be deleted
    const listResult = await client.query(`
      SELECT id, source_url, apify_author_username, created_at
      FROM t_trend_spotter_library
      WHERE platform = 'instagram'
      ORDER BY created_at DESC
    `);

    console.log(`📊 Found ${count} Instagram video(s) to delete:\n`);
    listResult.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ID: ${video.id}`);
      console.log(`     URL: ${video.source_url}`);
      console.log(`     Creator: ${video.apify_author_username || 'Unknown'}`);
      console.log(`     Created: ${video.created_at}`);
      console.log('');
    });

    console.log(`🗑️  Deleting ${count} Instagram video(s)...\n`);

    // Delete Instagram videos
    await client.query('BEGIN');
    
    const deleteResult = await client.query(`
      DELETE FROM t_trend_spotter_library
      WHERE platform = 'instagram'
      RETURNING id, source_url
    `);

    await client.query('COMMIT');

    console.log(`\n✅ Successfully deleted ${deleteResult.rows.length} Instagram video(s):\n`);
    deleteResult.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ID: ${video.id} - ${video.source_url}`);
    });
    console.log('');

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error removing Instagram videos:', error.message);
    console.error(error.stack);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

// Run the script
removeInstagramVideos()
  .then(() => {
    console.log('✅ Script completed successfully');
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Script failed:', err);
    process.exit(1);
  });

