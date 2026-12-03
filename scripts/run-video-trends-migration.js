#!/usr/bin/env node
/**
 * Run migration to add video-trends junction table
 */

require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Check if DATABASE_URL is set
if (!process.env.DATABASE_URL) {
  console.error('❌ Error: DATABASE_URL environment variable is not set.');
  console.error('\nTo run this migration:');
  console.error('  1. Set DATABASE_URL environment variable');
  console.error('  2. Or run on Railway where DATABASE_URL is automatically set');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' || process.env.DATABASE_URL.includes('sslmode=require') 
    ? { rejectUnauthorized: false } 
    : false
});

async function runMigration() {
  const client = await pool.connect();
  try {
    console.log('🚀 Running video-trends junction table migration...\n');
    
    const sql = fs.readFileSync(
      path.join(__dirname, 'add-video-trends-junction-table.sql'),
      'utf8'
    );
    
    await client.query('BEGIN');
    
    // Execute the migration SQL
    await client.query(sql);
    
    await client.query('COMMIT');
    
    console.log('✅ Migration complete!');
    console.log('\nCreated:');
    console.log('  - t_video_trends junction table');
    console.log('  - Indexes for efficient querying');
    console.log('  - Migrated existing trend_id assignments');
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', error.message);
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();

