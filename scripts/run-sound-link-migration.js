const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Try loading .env from root directory
const envPath = path.join(__dirname, '../.env');
require('dotenv').config({ path: envPath });

// Check for DATABASE_URL in various possible names
const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DB_URL;

if (!dbUrl) {
  console.error('❌ DATABASE_URL not found in environment variables');
  console.log('   Please ensure DATABASE_URL is set in your .env file');
  console.log('   Current env vars:', Object.keys(process.env).filter(k => k.includes('DATABASE') || k.includes('DB') || k.includes('POSTGRES')).join(', ') || 'none found');
  process.exit(1);
}

const pool = new Pool({
  connectionString: dbUrl,
  ssl: dbUrl?.includes('ssl') || dbUrl?.includes('railway') ? { rejectUnauthorized: false } : false
});

async function runMigration() {
  try {
    console.log('Running migration: add-sound-link-to-briefs.sql');
    
    const sqlFile = path.join(__dirname, 'add-sound-link-to-briefs.sql');
    const sql = fs.readFileSync(sqlFile, 'utf8');
    
    await pool.query(sql);
    
    console.log('✅ Migration completed successfully!');
    console.log('   Added sound_link column to t_content_board_briefs table');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    if (error.code === '42701') {
      console.log('   (Column already exists - migration may have already been run)');
    }
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();

