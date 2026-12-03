/**
 * Run email authentication database migration
 * Creates tables for email verification code authentication
 */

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
    console.log('🔄 Running email authentication migration...');
    
    // Read SQL file
    const sqlPath = path.join(__dirname, 'create-email-auth-tables.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    // Execute SQL
    await pool.query(sql);
    
    console.log('✅ Email authentication tables created successfully!');
    console.log('📋 Created tables:');
    console.log('   - users');
    console.log('   - email_verification_codes');
    console.log('   - user_sessions');
    console.log('   - auth_failed_attempts');
    console.log('   - auth_lockouts');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();

