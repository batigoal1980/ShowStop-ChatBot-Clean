require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DB_URL,
  ssl: process.env.DATABASE_URL?.includes('ssl') || process.env.POSTGRES_URL?.includes('ssl') ? { rejectUnauthorized: false } : false
});

async function runMigration() {
  try {
    console.log('Running migration: add-admin-flag-to-sessions.sql');
    
    const sqlFile = path.join(__dirname, 'add-admin-flag-to-sessions.sql');
    const sql = fs.readFileSync(sqlFile, 'utf8');
    
    await pool.query(sql);
    
    console.log('✅ Migration completed successfully!');
    console.log('   Added is_admin column to user_sessions table');
    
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

