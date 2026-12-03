const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function setupSavedReportsTable() {
  let client;
  
  try {
    console.log('🔌 Connecting to database...');
    client = await pool.connect();
    console.log('✅ Connected successfully!\n');
    
    // Read the SQL file
    const sqlFilePath = path.join(__dirname, 'create-saved-reports-table.sql');
    const sql = fs.readFileSync(sqlFilePath, 'utf8');
    
    console.log('📝 Creating t_saved_reports table...');
    await client.query(sql);
    console.log('✅ Table created successfully!\n');
    
    // Verify table creation
    const verifyQuery = `
      SELECT 
        column_name,
        data_type,
        is_nullable
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND table_name = 't_saved_reports'
      ORDER BY ordinal_position;
    `;
    
    const schema = await client.query(verifyQuery);
    
    if (schema.rows.length > 0) {
      console.log('📊 Table Schema:');
      schema.rows.forEach(col => {
        const nullable = col.is_nullable === 'YES' ? 'NULL' : 'NOT NULL';
        console.log(`   - ${col.column_name}: ${col.data_type} (${nullable})`);
      });
      console.log('\n✨ Setup complete! The saved reports feature is ready to use.');
    } else {
      console.log('⚠️  Warning: Table may not have been created properly');
    }
    
    // Check indexes
    const indexQuery = `
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 't_saved_reports'
      ORDER BY indexname;
    `;
    
    const indexes = await client.query(indexQuery);
    if (indexes.rows.length > 0) {
      console.log('\n🔍 Indexes:');
      indexes.rows.forEach(idx => {
        console.log(`   - ${idx.indexname}`);
      });
    }
    
  } catch (error) {
    console.error('❌ Error setting up table:', error.message);
    console.error('\nFull error:', error);
    process.exit(1);
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

// Run the setup
setupSavedReportsTable();

