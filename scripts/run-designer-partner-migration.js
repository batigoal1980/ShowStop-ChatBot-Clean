require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL environment variable is not set!');
  console.error('   Please set it in your .env file or as an environment variable.');
  console.error('   Example: DATABASE_URL=postgresql://user:password@host:port/database');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  try {
    console.log('🔄 Running designer partner migration...\n');
    
    // Read the SQL file
    const sqlPath = path.join(__dirname, 'add-designer-partner-fields.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    // Split by semicolons and execute each statement
    const statements = sql.split(';').filter(s => s.trim().length > 0);
    
    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i].trim();
      if (statement.length === 0) continue;
      
      console.log(`📝 Executing statement ${i + 1}/${statements.length}...`);
      console.log(statement.substring(0, 100) + (statement.length > 100 ? '...' : ''));
      
      try {
        await pool.query(statement);
        console.log('✅ Statement executed successfully\n');
      } catch (error) {
        // Ignore "already exists" errors for IF NOT EXISTS clauses
        if (error.message.includes('already exists') || error.message.includes('duplicate')) {
          console.log('⚠️  Statement skipped (already exists)\n');
        } else {
          throw error;
        }
      }
    }
    
    // Verify the update
    console.log('🔍 Verifying migration...');
    const result = await pool.query(
      `SELECT email, is_designer_partner, designer_partner_benefits_until 
       FROM users 
       WHERE LOWER(email) IN ('customer@example.com', 'user@example.com')
       ORDER BY email`
    );
    
    if (result.rows.length > 0) {
      console.log('\n✅ Migration completed successfully!');
      console.log('📊 Designer Partner Users:');
      result.rows.forEach((user, index) => {
        console.log(`\n   ${index + 1}. ${user.email}:`);
        console.log(`      Is Designer Partner: ${user.is_designer_partner}`);
        console.log(`      Benefits Until: ${user.designer_partner_benefits_until || 'Not set'}`);
      });
    } else {
      console.log('\n⚠️  No designer partner users found in database');
      console.log('   Migration completed, but users may need to be created first');
    }
    
  } catch (error) {
    console.error('\n❌ Migration failed:', error.message);
    console.error(error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();
