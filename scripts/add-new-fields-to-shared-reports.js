const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function addNewFieldsToSharedReports() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Adding new fields to shared_comprehensive_reports table...');
    
    // Add account_name column if it doesn't exist
    const addAccountNameQuery = `
      ALTER TABLE shared_comprehensive_reports 
      ADD COLUMN IF NOT EXISTS account_name VARCHAR(255);
    `;
    
    await client.query(addAccountNameQuery);
    console.log('✅ account_name column added');
    
    // Add timestamp column if it doesn't exist
    const addTimestampQuery = `
      ALTER TABLE shared_comprehensive_reports 
      ADD COLUMN IF NOT EXISTS timestamp BIGINT;
    `;
    
    await client.query(addTimestampQuery);
    console.log('✅ timestamp column added');
    
    // Create new indexes for the new fields
    const createNewIndexesQuery = `
      CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_account_name ON shared_comprehensive_reports(account_name);
      CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_timestamp ON shared_comprehensive_reports(timestamp);
      CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_date_range ON shared_comprehensive_reports(date_range);
    `;
    
    await client.query(createNewIndexesQuery);
    console.log('✅ New indexes created successfully');
    
    console.log('🎉 New fields added to shared_comprehensive_reports table successfully!');
    
  } catch (error) {
    console.error('❌ Error adding new fields:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Run the migration
addNewFieldsToSharedReports()
  .then(() => {
    console.log('Migration completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Migration failed:', error);
    process.exit(1);
  });
