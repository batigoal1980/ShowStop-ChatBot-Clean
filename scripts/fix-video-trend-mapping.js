#!/usr/bin/env node
/**
 * Fix video-trend mapping by linking videos to trends based on source_urls
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' || process.env.DATABASE_URL.includes('sslmode=require') 
    ? { rejectUnauthorized: false } 
    : false
});

async function fixMapping() {
  const client = await pool.connect();
  try {
    console.log('🔧 Fixing video-trend mappings...\n');
    
    // Get all trends with source_urls
    const trendsResult = await client.query(
      'SELECT id, trend_name, source_urls FROM t_trend_spotter_templates WHERE source_urls IS NOT NULL'
    );
    
    if (trendsResult.rows.length === 0) {
      console.log('⚠️  No trends with source URLs found.');
      return;
    }
    
    await client.query('BEGIN');
    
    let totalMappings = 0;
    
    for (const trend of trendsResult.rows) {
      const sourceUrls = Array.isArray(trend.source_urls) ? trend.source_urls : [];
      if (sourceUrls.length === 0) continue;
      
      console.log(`\n📊 Processing trend "${trend.trend_name}" (ID: ${trend.id}) with ${sourceUrls.length} source URLs...`);
      
      // Find matching videos by source_url
      const matchingVideos = await client.query(
        'SELECT id, source_url FROM t_trend_spotter_library WHERE source_url = ANY($1)',
        [sourceUrls]
      );
      
      console.log(`  Found ${matchingVideos.rows.length} matching videos`);
      
      for (const video of matchingVideos.rows) {
        // Insert into junction table
        try {
          await client.query(
            'INSERT INTO t_video_trends (video_id, trend_id) VALUES ($1, $2) ON CONFLICT (video_id, trend_id) DO NOTHING',
            [video.id, trend.id]
          );
          
          // Update legacy trend_id column if it's null
          await client.query(
            `UPDATE t_trend_spotter_library 
             SET trend_id = COALESCE(trend_id, $1) 
             WHERE id = $2 AND trend_id IS NULL`,
            [trend.id, video.id]
          );
          
          console.log(`    ✅ Linked video ID ${video.id} to trend ID ${trend.id}`);
          totalMappings++;
        } catch (error) {
          console.error(`    ❌ Error linking video ${video.id}: ${error.message}`);
        }
      }
    }
    
    await client.query('COMMIT');
    
    console.log(`\n✅ Fixed ${totalMappings} video-trend mappings!`);
    
    // Verify the fix
    const verifyResult = await client.query(
      'SELECT COUNT(*) as count FROM t_video_trends'
    );
    console.log(`\n📊 Total mappings in junction table: ${verifyResult.rows[0].count}`);
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error fixing mappings:', error.message);
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

fixMapping();

