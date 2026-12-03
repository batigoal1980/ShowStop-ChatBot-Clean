#!/usr/bin/env node
/**
 * Add 'draft' status to trend templates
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

async function runMigration() {
  const client = await pool.connect();
  try {
    console.log('🚀 Adding draft status to trend templates...\n');
    
    await client.query('BEGIN');
    
    // Drop existing constraint
    await client.query(`
      ALTER TABLE t_trend_spotter_templates 
      DROP CONSTRAINT IF EXISTS t_trend_spotter_templates_status_check;
    `);
    console.log('  ✅ Dropped existing constraint');
    
    // Add new constraint with draft status
    await client.query(`
      ALTER TABLE t_trend_spotter_templates 
      ADD CONSTRAINT t_trend_spotter_templates_status_check 
      CHECK (status IN ('pending', 'approved', 'rejected', 'draft'));
    `);
    console.log('  ✅ Added new constraint with draft status');
    
    await client.query('COMMIT');
    
    console.log('\n✅ Migration complete!');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();

