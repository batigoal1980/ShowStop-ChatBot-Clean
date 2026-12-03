#!/usr/bin/env node
/**
 * Check video-trends mapping in database
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' || process.env.DATABASE_URL.includes('sslmode=require') 
    ? { rejectUnauthorized: false } 
    : false
});

async function checkMapping() {
  const client = await pool.connect();
  try {
    console.log('🔍 Checking video-trends mapping...\n');
    
    // Check trends
    const trendsResult = await client.query('SELECT id, trend_name, status FROM t_trend_spotter_templates ORDER BY id');
    console.log(`📊 Found ${trendsResult.rows.length} trends:`);
    trendsResult.rows.forEach(t => {
      console.log(`  - ID: ${t.id}, Name: "${t.trend_name}", Status: ${t.status}`);
    });
    console.log('');
    
    // Check videos with trend_id (legacy)
    const videosWithTrendId = await client.query(
      'SELECT id, source_url, trend_id FROM t_trend_spotter_library WHERE trend_id IS NOT NULL'
    );
    console.log(`📹 Found ${videosWithTrendId.rows.length} videos with trend_id (legacy):`);
    videosWithTrendId.rows.forEach(v => {
      console.log(`  - Video ID: ${v.id}, Trend ID: ${v.trend_id}, URL: ${v.source_url.substring(0, 50)}...`);
    });
    console.log('');
    
    // Check junction table
    const junctionResult = await client.query(
      `SELECT vt.video_id, vt.trend_id, l.source_url, t.trend_name 
       FROM t_video_trends vt
       JOIN t_trend_spotter_library l ON vt.video_id = l.id
       JOIN t_trend_spotter_templates t ON vt.trend_id = t.id
       ORDER BY vt.video_id`
    );
    console.log(`🔗 Found ${junctionResult.rows.length} video-trend mappings in junction table:`);
    junctionResult.rows.forEach(m => {
      console.log(`  - Video ID: ${m.video_id}, Trend: "${m.trend_name}" (ID: ${m.trend_id}), URL: ${m.source_url.substring(0, 50)}...`);
    });
    console.log('');
    
    // Check if there are videos with trend_id but not in junction table
    const missingMappings = await client.query(
      `SELECT l.id, l.source_url, l.trend_id, t.trend_name
       FROM t_trend_spotter_library l
       JOIN t_trend_spotter_templates t ON l.trend_id = t.id
       WHERE l.trend_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM t_video_trends vt WHERE vt.video_id = l.id AND vt.trend_id = l.trend_id
       )`
    );
    
    if (missingMappings.rows.length > 0) {
      console.log(`⚠️  Found ${missingMappings.rows.length} videos with trend_id but missing from junction table:`);
      missingMappings.rows.forEach(m => {
        console.log(`  - Video ID: ${m.id}, Trend: "${m.trend_name}" (ID: ${m.trend_id})`);
      });
      console.log('\n💡 These need to be migrated to the junction table.');
    } else {
      console.log('✅ All videos with trend_id are properly mapped in junction table.');
    }
    
  } catch (error) {
    console.error('❌ Error checking mapping:', error.message);
    console.error('\nFull error:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

checkMapping();




