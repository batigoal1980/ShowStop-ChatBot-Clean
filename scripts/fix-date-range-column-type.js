const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function fixDateRangeColumnType() {
  const client = await pool.connect();
  
  try {
    console.log('🔧 Fixing date_range column type from INTEGER to VARCHAR...');
    
    // Change date_range column type from INTEGER to VARCHAR
    const alterColumnQuery = `
      ALTER TABLE shared_comprehensive_reports 
      ALTER COLUMN date_range TYPE VARCHAR(50);
    `;
    
    await client.query(alterColumnQuery);
    console.log('✅ date_range column type changed to VARCHAR successfully');
    
    console.log('🎉 Date range column type fix completed successfully!');
    
  } catch (error) {
    console.error('❌ Error fixing date_range column type:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Run the fix
fixDateRangeColumnType()
  .then(() => {
    console.log('Fix completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fix failed:', error);
    process.exit(1);
  });
