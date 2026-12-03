/**
 * Clear old verification codes from database
 * Useful for development/testing when rate limits are hit
 */

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function clearCodes() {
  try {
    console.log('🔄 Clearing old verification codes...');
    
    // Delete expired codes
    const expiredResult = await pool.query(
      'DELETE FROM email_verification_codes WHERE expires_at < NOW()'
    );
    console.log(`✅ Deleted ${expiredResult.rowCount} expired codes`);
    
    // Delete used codes older than 1 hour
    const usedResult = await pool.query(
      `DELETE FROM email_verification_codes 
       WHERE used = TRUE AND created_at < NOW() - INTERVAL '1 hour'`
    );
    console.log(`✅ Deleted ${usedResult.rowCount} old used codes`);
    
    // Optionally, delete all codes for a specific email (uncomment and set email)
    // const emailResult = await pool.query(
    //   'DELETE FROM email_verification_codes WHERE email = $1',
    //   ['your-email@example.com']
    // );
    // console.log(`✅ Deleted ${emailResult.rowCount} codes for email`);
    
    console.log('✅ Cleanup complete!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error clearing codes:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

clearCodes();

