require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

// Extract timestamp from job ID: job_1765692950418_k92iip
const jobId = process.argv[2] || 'job_1765692950418_k92iip';
const timestampMatch = jobId.match(/job_(\d+)_/);
const timestamp = timestampMatch ? parseInt(timestampMatch[1]) : null;

if (!timestamp) {
  console.error('❌ Could not extract timestamp from job ID:', jobId);
  process.exit(1);
}

const jobTime = new Date(timestamp);
const startTime = new Date(timestamp - 60000); // 1 minute before
const endTime = new Date(timestamp + 600000); // 10 minutes after

async function checkJobVideos() {
  const client = await pool.connect();
  try {
    console.log(`🔍 Checking videos for job: ${jobId}\n`);
    console.log(`   Job timestamp: ${jobTime.toISOString()}`);
    console.log(`   Checking videos created between: ${startTime.toISOString()} and ${endTime.toISOString()}\n`);

    // Check for videos created around that time
    const result = await client.query(`
      SELECT id, user_id, source_url, platform, created_at, apify_author_username
      FROM t_trend_spotter_library
      WHERE created_at >= $1 AND created_at <= $2
      ORDER BY created_at DESC
    `, [startTime, endTime]);

    console.log(`📊 Found ${result.rows.length} video(s) created in that time window:\n`);
    
    if (result.rows.length === 0) {
      console.log('❌ No videos found! The job may have failed or videos were not saved.\n');
      console.log('   Possible reasons:');
      console.log('   - Job failed during processing');
      console.log('   - Videos were saved with a different user_id');
      console.log('   - Videos were saved outside the time window');
    } else {
      result.rows.forEach((video, idx) => {
        console.log(`  ${idx + 1}. ID: ${video.id}`);
        console.log(`     User ID: ${video.user_id}`);
        console.log(`     URL: ${video.source_url}`);
        console.log(`     Platform: ${video.platform}`);
        console.log(`     Creator: ${video.apify_author_username || 'Unknown'}`);
        console.log(`     Created: ${video.created_at}`);
        console.log('');
      });
    }

    // Also check all recent videos for the hardcoded user
    const userResult = await client.query(`
      SELECT id, source_url, platform, created_at
      FROM t_trend_spotter_library
      WHERE user_id = 'act_1000000000000001'
      ORDER BY created_at DESC
      LIMIT 10
    `);

    console.log(`\n📊 Most recent videos for user act_1000000000000001:\n`);
    userResult.rows.forEach((video, idx) => {
      console.log(`  ${idx + 1}. ID: ${video.id}, URL: ${video.source_url.substring(0, 60)}..., Created: ${video.created_at}`);
    });

  } catch (error) {
    console.error('❌ Error checking videos:', error.message);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

checkJobVideos()
  .then(() => {
    console.log('\n✅ Script completed');
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Script failed:', err);
    process.exit(1);
  });




