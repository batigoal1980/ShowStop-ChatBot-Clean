const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function testInsert() {
  try {
    console.log('🧪 Testing INSERT into t_user_feedback...');
    
    // Test insert
    const result = await pool.query(
      `INSERT INTO t_user_feedback 
       (user_id, user_email, overall_rating, favorite_features, top_asks)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [
        'test@example.com',
        'test@example.com',
        5,
        ['video_library', 'trend_library'],
        'Test feedback'
      ]
    );
    
    console.log('✅ Insert successful!');
    console.log('📝 Inserted feedback ID:', result.rows[0].id);
    console.log('📅 Created at:', result.rows[0].created_at);
    
    // Clean up test data
    await pool.query('DELETE FROM t_user_feedback WHERE user_email = $1', ['test@example.com']);
    console.log('🧹 Test data cleaned up');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error('Code:', error.code);
    console.error('Detail:', error.detail);
    
    // Try with schema prefix
    if (error.code === '42P01') {
      console.log('\n🔧 Trying with public schema prefix...');
      try {
        const result2 = await pool.query(
          `INSERT INTO public.t_user_feedback 
           (user_id, user_email, overall_rating, favorite_features, top_asks)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, created_at`,
          [
            'test@example.com',
            'test@example.com',
            5,
            ['video_library'],
            'Test'
          ]
        );
        console.log('✅ Insert with schema prefix successful!');
        await pool.query('DELETE FROM public.t_user_feedback WHERE user_email = $1', ['test@example.com']);
      } catch (error2) {
        console.error('❌ Still failed:', error2.message);
      }
    }
    
    process.exit(1);
  } finally {
    await pool.end();
  }
}

testInsert();
