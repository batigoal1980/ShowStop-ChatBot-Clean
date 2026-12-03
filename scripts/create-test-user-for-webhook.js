require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function createTestUser() {
  try {
    const testEmail = 'stripe@example.com';
    
    // Check if user already exists
    const existing = await pool.query(
      'SELECT id, email FROM users WHERE email = $1',
      [testEmail]
    );
    
    if (existing.rows.length > 0) {
      console.log(`✅ Test user already exists:`);
      console.log(`   ID: ${existing.rows[0].id}`);
      console.log(`   Email: ${existing.rows[0].email}`);
      return existing.rows[0];
    }
    
    // Create test user
    const result = await pool.query(
      `INSERT INTO users (email, name, status, has_paid)
       VALUES ($1, $2, 'active', false)
       RETURNING id, email, has_paid`,
      [testEmail, 'Stripe Test User']
    );
    
    console.log(`✅ Created test user for webhook testing:`);
    console.log(`   ID: ${result.rows[0].id}`);
    console.log(`   Email: ${result.rows[0].email}`);
    console.log(`   Has Paid: ${result.rows[0].has_paid}`);
    console.log(`\n📝 This user will be unlocked when webhook receives payment events.`);
    
    return result.rows[0];
  } catch (error) {
    console.error('❌ Error creating test user:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

createTestUser();




