#!/usr/bin/env node
/**
 * Check library videos and their potential trend assignments
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' || process.env.DATABASE_URL.includes('sslmode=require') 
    ? { rejectUnauthorized: false } 
    : false
});

async function checkLibrary() {
  const client = await pool.connect();
  try {
    console.log('🔍 Checking library videos...\n');
    
    // Get all videos
    const videosResult = await client.query(
      'SELECT id, user_id, source_url, trend_id, created_at FROM t_trend_spotter_library ORDER BY created_at DESC'
    );
    console.log(`📹 Found ${videosResult.rows.length} videos in library:`);
    videosResult.rows.forEach(v => {
      console.log(`  - Video ID: ${v.id}, User: ${v.user_id}, Trend ID: ${v.trend_id || 'NULL'}, URL: ${v.source_url.substring(0, 60)}...`);
    });
    console.log('');
    
    // Get all trends
    const trendsResult = await client.query(
      'SELECT id, trend_name, status, video_count FROM t_trend_spotter_templates ORDER BY id'
    );
    console.log(`📊 Found ${trendsResult.rows.length} trends:`);
    trendsResult.rows.forEach(t => {
      console.log(`  - Trend ID: ${t.id}, Name: "${t.trend_name}", Status: ${t.status}, Video Count: ${t.video_count}`);
    });
    console.log('');
    
    // Check junction table
    const junctionResult = await client.query(
      'SELECT video_id, trend_id FROM t_video_trends ORDER BY video_id'
    );
    console.log(`🔗 Found ${junctionResult.rows.length} mappings in junction table`);
    if (junctionResult.rows.length > 0) {
      junctionResult.rows.forEach(m => {
        console.log(`  - Video ID: ${m.video_id} -> Trend ID: ${m.trend_id}`);
      });
    }
    console.log('');
    
    // Check if videos should be linked based on source_urls in trends
    const trendsWithUrls = await client.query(
      'SELECT id, trend_name, source_urls FROM t_trend_spotter_templates WHERE source_urls IS NOT NULL'
    );
    if (trendsWithUrls.rows.length > 0) {
      console.log('💡 Trends with source URLs (potential matches):');
      for (const trend of trendsWithUrls.rows) {
        const sourceUrls = Array.isArray(trend.source_urls) ? trend.source_urls : [];
        console.log(`  - Trend "${trend.trend_name}" (ID: ${trend.id}) has ${sourceUrls.length} source URLs`);
        
        // Find matching videos
        if (sourceUrls.length > 0) {
          const placeholders = sourceUrls.map((_, i) => `$${i + 2}`).join(', ');
          const matchingVideos = await client.query(
            `SELECT id, source_url FROM t_trend_spotter_library WHERE source_url = ANY(ARRAY[${placeholders}])`,
            [trend.id, ...sourceUrls]
          );
          console.log(`    Found ${matchingVideos.rows.length} matching videos in library`);
          if (matchingVideos.rows.length > 0) {
            matchingVideos.rows.forEach(v => {
              console.log(`      - Video ID: ${v.id}, URL: ${v.source_url.substring(0, 60)}...`);
            });
          }
        }
      }
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('\nFull error:', error);
  } finally {
    client.release();
    await pool.end();
  }
}

checkLibrary();




