const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  try {
    console.log('🔄 Running Stripe customer ID migration...');
    
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'add-stripe-customer-field.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    // Execute the migration
    await pool.query(sql);
    
    console.log('✅ Stripe migration completed successfully!');
    console.log('   - Added stripe_customer_id column to users table');
    console.log('   - Created index on stripe_customer_id column');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  }
}

runMigration();

