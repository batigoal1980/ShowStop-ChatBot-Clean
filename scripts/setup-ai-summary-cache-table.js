const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function setupAiSummaryCacheTable() {
  let client;
  
  try {
    console.log('🔌 Connecting to database...');
    client = await pool.connect();
    console.log('✅ Connected successfully!\n');
    
    // Read the SQL file
    const sqlFilePath = path.join(__dirname, 'create-ai-summary-cache-table.sql');
    const sql = fs.readFileSync(sqlFilePath, 'utf8');
    
    console.log('📝 Creating t_ai_summary_cache table...');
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
      AND table_name = 't_ai_summary_cache'
      ORDER BY ordinal_position;
    `;
    
    const schema = await client.query(verifyQuery);
    
    if (schema.rows.length > 0) {
      console.log('📊 Table Schema:');
      schema.rows.forEach(col => {
        const nullable = col.is_nullable === 'YES' ? 'NULL' : 'NOT NULL';
        console.log(`   - ${col.column_name}: ${col.data_type} (${nullable})`);
      });
      console.log('\n✨ Setup complete! The AI summary cache feature is ready to use.');
    } else {
      console.log('⚠️  Warning: Table may not have been created properly');
    }
    
    // Check indexes
    const indexQuery = `
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 't_ai_summary_cache'
      ORDER BY indexname;
    `;
    
    const indexes = await client.query(indexQuery);
    if (indexes.rows.length > 0) {
      console.log('\n🔍 Indexes:');
      indexes.rows.forEach(idx => {
        console.log(`   - ${idx.indexname}`);
      });
    }
    
    // Check constraints
    const constraintQuery = `
      SELECT constraint_name, constraint_type
      FROM information_schema.table_constraints
      WHERE table_schema = 'public'
      AND table_name = 't_ai_summary_cache';
    `;
    
    const constraints = await client.query(constraintQuery);
    if (constraints.rows.length > 0) {
      console.log('\n🔒 Constraints:');
      constraints.rows.forEach(con => {
        console.log(`   - ${con.constraint_name}: ${con.constraint_type}`);
      });
    }
    
    console.log('\n🎉 AI Summary Cache table setup completed successfully!');
    
  } catch (error) {
    console.error('❌ Error setting up AI summary cache table:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

// Run the setup if this script is executed directly
if (require.main === module) {
  setupAiSummaryCacheTable()
    .then(() => {
      console.log('\n✅ Script completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { setupAiSummaryCacheTable };

