#!/usr/bin/env node
/**
 * Clean video library database
 * This script removes all videos from t_trend_spotter_library
 * 
 * WARNING: This will delete all video library data!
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

async function cleanLibrary() {
  const client = await pool.connect();
  try {
    console.log('🚀 Cleaning video library...\n');
    
    // Get count before deletion
    const countResult = await client.query('SELECT COUNT(*) FROM t_trend_spotter_library');
    const count = parseInt(countResult.rows[0].count);
    
    console.log(`  📊 Found ${count} videos in library`);
    
    if (count === 0) {
      console.log('  ✅ Library is already empty');
      return;
    }
    
    await client.query('BEGIN');
    
    // Delete all videos
    await client.query('DELETE FROM t_trend_spotter_library');
    
    await client.query('COMMIT');
    
    console.log(`\n✅ Successfully deleted ${count} videos from library`);
    console.log('   You can now re-add videos and they will use Apify metadata as the primary source.\n');
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error cleaning library:', error.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

// Confirm before running
const readline = require('readline');
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

rl.question('⚠️  WARNING: This will delete ALL videos from the library. Continue? (yes/no): ', (answer) => {
  if (answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y') {
    cleanLibrary();
  } else {
    console.log('❌ Operation cancelled.');
    process.exit(0);
  }
  rl.close();
});

