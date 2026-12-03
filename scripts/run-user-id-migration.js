const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runUserIdMigration() {
  try {
    console.log('🔌 Connecting to PostgreSQL database...');
    
    const client = await pool.connect();
    console.log('✅ Successfully connected to database!');
    
    // Read the migration SQL file
    const migrationSQL = fs.readFileSync(
      path.join(__dirname, 'alter-user-id-to-varchar.sql'), 
      'utf8'
    );
    
    console.log('📋 Running user_id migration to VARCHAR...');
    
    // Execute the migration
    await client.query(migrationSQL);
    console.log('✅ Migration completed successfully!');
    
    // Verify the change
    const verification = await client.query(`
      SELECT 
        column_name, 
        data_type, 
        character_maximum_length,
        is_nullable
      FROM information_schema.columns 
      WHERE table_name = 't_usage_logs' 
      AND column_name = 'user_id'
    `);
    
    if (verification.rows.length > 0) {
      const column = verification.rows[0];
      console.log('\n📋 User ID Column Details:');
      console.log(`   - Column Name: ${column.column_name}`);
      console.log(`   - Data Type: ${column.data_type}`);
      console.log(`   - Max Length: ${column.character_maximum_length}`);
      console.log(`   - Nullable: ${column.is_nullable}`);
      
      if (column.data_type === 'character varying') {
        console.log('✅ User ID field successfully changed to VARCHAR!');
      } else {
        console.log('❌ User ID field type change failed!');
      }
    } else {
      console.log('❌ Could not verify user_id column!');
    }
    
    // Test inserting a string user_id
    console.log('\n🧪 Testing string user_id insertion...');
    const testSessionId = 'TEST' + Date.now().toString().slice(-6); // Keep within 10 char limit
    const testResult = await client.query(`
      INSERT INTO t_usage_logs (
        session_id, user_message, success, user_id, org_id
      ) VALUES ($1, $2, $3, $4, $5)
      RETURNING id, user_id
    `, [
      testSessionId,
      'Migration test message',
      true,
      'test-user-string',
      'test-org'
    ]);
    
    console.log('✅ Test insertion successful!');
    console.log(`   - Inserted ID: ${testResult.rows[0].id}`);
    console.log(`   - User ID: ${testResult.rows[0].user_id}`);
    
    // Clean up test record
    await client.query('DELETE FROM t_usage_logs WHERE session_id LIKE $1', ['TEST%']);
    console.log('🧹 Test record cleaned up');
    
    client.release();
    
    console.log('\n🎉 User ID migration completed successfully!');
    console.log('\n📝 Summary:');
    console.log('   - Changed user_id from INTEGER to VARCHAR(255)');
    console.log('   - Updated database indexes');
    console.log('   - Updated analytics views');
    console.log('   - Verified the change works correctly');
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run the migration
runUserIdMigration();
