#!/usr/bin/env node
/**
 * Verify that Apify metadata is being stored correctly
 * This script checks a sample video to see what's stored in apify_metadata
 */

const { Pool } = require('pg');
require('dotenv').config();

if (!process.env.DATABASE_URL) {
  console.error('❌ Error: DATABASE_URL environment variable is not set.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' || process.env.DATABASE_URL.includes('sslmode=require') 
    ? { rejectUnauthorized: false } 
    : false
});

async function verifyStorage() {
  const client = await pool.connect();
  try {
    console.log('🔍 Checking Apify metadata storage...\n');
    
    // Get a sample video
    const result = await client.query(`
      SELECT 
        id,
        source_url,
        apify_metadata,
        apify_hashtags,
        apify_caption,
        apify_author_username,
        apify_likes,
        apify_comments,
        apify_shares,
        apify_views,
        apify_posted_date
      FROM t_trend_spotter_library 
      WHERE apify_metadata IS NOT NULL 
      LIMIT 1
    `);
    
    if (result.rows.length === 0) {
      console.log('⚠️  No videos found with Apify metadata. Add some videos first.');
      return;
    }
    
    const video = result.rows[0];
    console.log(`📹 Video ID: ${video.id}`);
    console.log(`🔗 Source URL: ${video.source_url}\n`);
    
    // Parse the JSONB metadata
    const metadata = typeof video.apify_metadata === 'string' 
      ? JSON.parse(video.apify_metadata) 
      : video.apify_metadata;
    
    console.log('📊 Apify Metadata (JSONB) - Full Response:');
    console.log(`   Total fields: ${Object.keys(metadata).length}`);
    console.log(`   Fields: ${Object.keys(metadata).join(', ')}\n`);
    
    // Show some key fields
    console.log('🔑 Key Fields from JSONB:');
    if (metadata.text) console.log(`   text: ${metadata.text.substring(0, 100)}...`);
    if (metadata.createTimeISO) console.log(`   createTimeISO: ${metadata.createTimeISO}`);
    if (metadata.createTime) console.log(`   createTime: ${metadata.createTime}`);
    if (metadata.diggCount !== undefined) console.log(`   diggCount: ${metadata.diggCount}`);
    if (metadata.playCount !== undefined) console.log(`   playCount: ${metadata.playCount}`);
    if (metadata.commentCount !== undefined) console.log(`   commentCount: ${metadata.commentCount}`);
    if (metadata.shareCount !== undefined) console.log(`   shareCount: ${metadata.shareCount}`);
    if (metadata.authorMeta) {
      console.log(`   authorMeta.name: ${metadata.authorMeta.name || metadata.authorMeta.uniqueId || 'N/A'}`);
    }
    if (metadata.musicMeta) {
      console.log(`   musicMeta.musicName: ${metadata.musicMeta.musicName || 'N/A'}`);
      console.log(`   musicMeta.musicAuthor: ${metadata.musicMeta.musicAuthor || 'N/A'}`);
    }
    console.log('');
    
    // Compare with extracted columns
    console.log('📋 Extracted Columns (for comparison):');
    console.log(`   apify_hashtags: ${JSON.stringify(video.apify_hashtags)}`);
    console.log(`   apify_caption: ${video.apify_caption?.substring(0, 100) || 'N/A'}...`);
    console.log(`   apify_author_username: ${video.apify_author_username || 'N/A'}`);
    console.log(`   apify_likes: ${video.apify_likes}`);
    console.log(`   apify_comments: ${video.apify_comments}`);
    console.log(`   apify_shares: ${video.apify_shares}`);
    console.log(`   apify_views: ${video.apify_views}`);
    console.log(`   apify_posted_date: ${video.apify_posted_date || 'N/A'}`);
    console.log('');
    
    // Check if all expected fields are present
    const expectedFields = ['text', 'diggCount', 'playCount', 'commentCount', 'shareCount'];
    const missingFields = expectedFields.filter(field => metadata[field] === undefined);
    
    if (missingFields.length > 0) {
      console.log(`⚠️  Missing expected fields: ${missingFields.join(', ')}`);
    } else {
      console.log('✅ All expected Apify fields are present in apify_metadata JSONB!');
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

verifyStorage();

