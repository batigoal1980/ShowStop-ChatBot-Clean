const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  let client;
  
  try {
    console.log('🔧 Starting report type migration...');
    console.log('🔌 Connecting to database...');
    
    client = await pool.connect();
    console.log('✅ Connected successfully!\n');
    
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'add-report-type-to-saved-reports.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    console.log('📝 Executing migration SQL...');
    await client.query(sql);
    
    console.log('✅ Migration completed successfully!');
    console.log('   - Added report_type column to t_saved_reports');
    console.log('   - Ensured start_date and end_date columns exist');
    console.log('   - Created index on report_type\n');
    
    // Verify the migration
    const verifyQuery = `
      SELECT 
        column_name,
        data_type,
        is_nullable
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND table_name = 't_saved_reports'
      AND column_name IN ('report_type', 'start_date', 'end_date', 'date_range_days')
      ORDER BY column_name;
    `;
    
    const columns = await client.query(verifyQuery);
    
    if (columns.rows.length > 0) {
      console.log('📊 Verified Columns:');
      columns.rows.forEach(col => {
        const nullable = col.is_nullable === 'YES' ? 'NULL' : 'NOT NULL';
        console.log(`   - ${col.column_name}: ${col.data_type} (${nullable})`);
      });
    }
    
    // Check indexes
    const indexQuery = `
      SELECT indexname
      FROM pg_indexes
      WHERE tablename = 't_saved_reports'
      AND indexname = 'idx_saved_reports_report_type';
    `;
    
    const indexes = await client.query(indexQuery);
    if (indexes.rows.length > 0) {
      console.log('\n🔍 Index created: idx_saved_reports_report_type');
    }
    
    console.log('\n✨ Migration complete! The saved reports table now supports:');
    console.log('   - Report type selection');
    console.log('   - Custom date ranges (start_date, end_date)');
    console.log('   - Preset date ranges (date_range_days)');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

// Run the migration
runMigration();

