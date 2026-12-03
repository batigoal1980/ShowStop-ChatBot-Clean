const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkTable() {
  try {
    console.log('🔍 Checking if t_user_feedback table exists...');
    console.log('📊 Database URL:', process.env.DATABASE_URL ? 'Set (hidden)' : 'Not set');
    
    // Check if table exists
    const result = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public'
        AND table_name = 't_user_feedback'
      );
    `);
    
    if (result.rows[0].exists) {
      console.log('✅ Table t_user_feedback exists!');
      
      // Get table structure
      const structure = await pool.query(`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_name = 't_user_feedback'
        ORDER BY ordinal_position;
      `);
      
      console.log('\n📋 Table structure:');
      structure.rows.forEach(col => {
        console.log(`   - ${col.column_name}: ${col.data_type} (nullable: ${col.is_nullable})`);
      });
      
      // Check indexes
      const indexes = await pool.query(`
        SELECT indexname 
        FROM pg_indexes 
        WHERE tablename = 't_user_feedback';
      `);
      
      console.log(`\n📊 Indexes (${indexes.rows.length}):`);
      indexes.rows.forEach(idx => {
        console.log(`   - ${idx.indexname}`);
      });
    } else {
      console.log('❌ Table t_user_feedback does NOT exist!');
      console.log('🔧 Creating table now...');
      
      // Create table
      await pool.query(`
        CREATE TABLE IF NOT EXISTS t_user_feedback (
          id SERIAL PRIMARY KEY,
          user_id VARCHAR(255) NOT NULL,
          user_email VARCHAR(255),
          overall_rating INTEGER NOT NULL CHECK (overall_rating >= 1 AND overall_rating <= 5),
          favorite_features TEXT[] DEFAULT '{}',
          top_asks TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `);
      
      // Create indexes
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_user_feedback_user_id ON t_user_feedback(user_id);
        CREATE INDEX IF NOT EXISTS idx_user_feedback_created_at ON t_user_feedback(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_user_feedback_overall_rating ON t_user_feedback(overall_rating);
      `);
      
      console.log('✅ Table created successfully!');
    }
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Full error:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

checkTable();
