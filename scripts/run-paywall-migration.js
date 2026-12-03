/**
 * Run migration to add is_hidden field for paywall feature
 * This script adds the is_hidden column to t_trend_spotter_library and t_content_board_briefs
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  const client = await pool.connect();
  
  try {
    console.log('🔄 Starting migration: Adding is_hidden field for paywall feature...\n');
    
    await client.query('BEGIN');
    
    // Add is_hidden to video library table
    console.log('📹 Adding is_hidden to t_trend_spotter_library...');
    await client.query(`
      ALTER TABLE t_trend_spotter_library 
      ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE
    `);
    console.log('   ✅ Added is_hidden to t_trend_spotter_library');
    
    // Add is_hidden to content board briefs table
    console.log('💡 Adding is_hidden to t_content_board_briefs...');
    await client.query(`
      ALTER TABLE t_content_board_briefs 
      ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE
    `);
    console.log('   ✅ Added is_hidden to t_content_board_briefs');
    
    // Create indexes
    console.log('📊 Creating indexes...');
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_is_hidden 
      ON t_trend_spotter_library(user_id, is_hidden)
    `);
    console.log('   ✅ Created index on t_trend_spotter_library');
    
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_content_board_briefs_is_hidden 
      ON t_content_board_briefs(user_id, is_hidden)
    `);
    console.log('   ✅ Created index on t_content_board_briefs');
    
    await client.query('COMMIT');
    
    console.log('\n✅ Migration completed successfully!');
    console.log('\n📝 Summary:');
    console.log('   - Added is_hidden column to t_trend_spotter_library');
    console.log('   - Added is_hidden column to t_content_board_briefs');
    console.log('   - Created indexes for better query performance');
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('\n❌ Migration failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();

