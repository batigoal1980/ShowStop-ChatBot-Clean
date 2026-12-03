const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function setupSharedComprehensiveReportsTable() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Setting up shared_comprehensive_reports table...');
    
    // Create table
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS shared_comprehensive_reports (
        id SERIAL PRIMARY KEY,
        account_id VARCHAR(255) NOT NULL,
        date_range INTEGER NOT NULL,
        report_data JSONB NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        status VARCHAR(50) DEFAULT 'completed',
        access_count INTEGER DEFAULT 0,
        last_accessed TIMESTAMP WITH TIME ZONE
      );
    `;
    
    await client.query(createTableQuery);
    console.log('✅ Table created successfully');
    
    // Create indexes
    const createIndexesQuery = `
      CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_account_id ON shared_comprehensive_reports(account_id);
      CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_created_at ON shared_comprehensive_reports(created_at);
    `;
    
    await client.query(createIndexesQuery);
    console.log('✅ Indexes created successfully');
    
    // Add comment
    const addCommentQuery = `
      COMMENT ON TABLE shared_comprehensive_reports IS 'Stores shared comprehensive creative reports with full data including assets, metrics, and LLM insights';
    `;
    
    await client.query(addCommentQuery);
    console.log('✅ Table comment added');
    
    console.log('🎉 Shared comprehensive reports table setup completed successfully!');
    
  } catch (error) {
    console.error('❌ Error setting up table:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Run the setup
setupSharedComprehensiveReportsTable()
  .then(() => {
    console.log('Setup completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Setup failed:', error);
    process.exit(1);
  });
