const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runScript() {
  try {
    console.log('📝 Running feedback table creation script...');
    
    const sqlScript = fs.readFileSync(
      path.join(__dirname, 'create-feedback-table.sql'),
      'utf8'
    );

    await pool.query(sqlScript);
    
    console.log('✅ Feedback table created successfully!');
    
    // Verify table exists
    const result = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 't_user_feedback'
      );
    `);
    
    if (result.rows[0].exists) {
      console.log('✅ Table verification: t_user_feedback exists');
      
      // Check indexes
      const indexResult = await pool.query(`
        SELECT indexname 
        FROM pg_indexes 
        WHERE tablename = 't_user_feedback';
      `);
      
      console.log(`✅ Created ${indexResult.rows.length} index(es):`);
      indexResult.rows.forEach(row => {
        console.log(`   - ${row.indexname}`);
      });
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error running script:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runScript();
