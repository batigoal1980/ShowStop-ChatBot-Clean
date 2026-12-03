#!/usr/bin/env node
/**
 * Add Library Columns Migration
 * This script adds missing columns to t_trend_spotter_library table
 * 
 * Usage:
 *   - On Railway: Run via Railway CLI or add as a deploy script
 *   - Locally: Set DATABASE_URL environment variable first
 */

const { Pool } = require('pg');
require('dotenv').config();

// Check if DATABASE_URL is set
if (!process.env.DATABASE_URL) {
  console.error('❌ Error: DATABASE_URL environment variable is not set.');
  console.error('\nTo run this migration:');
  console.error('  1. Set DATABASE_URL environment variable');
  console.error('  2. Or run on Railway where DATABASE_URL is automatically set');
  console.error('\nAlternatively, you can run the SQL directly:');
  console.error('  psql $DATABASE_URL -f scripts/update-trend-spotter-schema.sql');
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
    console.log('🚀 Adding missing columns to t_trend_spotter_library...\n');
    
    await client.query('BEGIN');
    
    await client.query(`
      ALTER TABLE t_trend_spotter_library 
      ADD COLUMN IF NOT EXISTS apify_posted_date TIMESTAMP WITH TIME ZONE;
    `);
    console.log('  ✅ Added apify_posted_date column');
    
    await client.query(`
      ALTER TABLE t_trend_spotter_library 
      ADD COLUMN IF NOT EXISTS trend_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE SET NULL;
    `);
    console.log('  ✅ Added trend_id column');
    
    await client.query(`
      ALTER TABLE t_trend_spotter_library 
      ADD COLUMN IF NOT EXISTS user_tags TEXT[] DEFAULT '{}';
    `);
    console.log('  ✅ Added user_tags column');
    
    await client.query('COMMIT');
    
    console.log('\n✅ Migration complete!');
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

