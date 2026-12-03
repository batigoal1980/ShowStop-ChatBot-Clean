#!/usr/bin/env node
/**
 * Run Trend Spotter Schema Migration
 * This script runs the database migration for the new trend spotter features
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  const client = await pool.connect();
  
  try {
    console.log('🚀 Starting Trend Spotter schema migration...\n');
    
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'update-trend-spotter-schema.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    // Execute the migration
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    
    console.log('✅ Migration completed successfully!\n');
    console.log('Added:');
    console.log('  - status field to t_trend_spotter_templates');
    console.log('  - New trend structure fields (hook, trend_type, trend_anchor, etc.)');
    console.log('  - t_trend_spotter_library table');
    console.log('  - t_content_board_briefs table');
    console.log('  - t_brief_collaborators table');
    console.log('  - t_brief_comments table');
    console.log('  - All necessary indexes\n');
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', error.message);
    console.error(error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();

