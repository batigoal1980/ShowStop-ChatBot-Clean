const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  try {
    console.log('🔧 Starting date range migration...');
    
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'add-custom-date-range-to-reports.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    console.log('📝 Executing migration SQL...');
    await pool.query(sql);
    
    console.log('✅ Migration completed successfully!');
    console.log('   - Added start_date column to t_saved_reports');
    console.log('   - Added end_date column to t_saved_reports');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  }
}

runMigration();

