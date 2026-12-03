#!/usr/bin/env node
/**
 * Run migration to create t_brief_videos junction table
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  const client = await pool.connect();
  try {
    console.log('🔄 Running migration: add-brief-videos-junction-table.sql');
    
    const sql = fs.readFileSync(
      path.join(__dirname, 'add-brief-videos-junction-table.sql'),
      'utf8'
    );
    
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    
    console.log('✅ Migration completed successfully!');
    console.log('   Created table: t_brief_videos');
    console.log('   Created indexes: idx_brief_videos_brief_id, idx_brief_videos_video_id');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '42P07') {
      console.log('⚠️  Table already exists, skipping...');
    } else {
      console.error('❌ Migration failed:', error);
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
