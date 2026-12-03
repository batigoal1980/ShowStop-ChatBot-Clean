const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkSchema() {
  try {
    // Get column names for t_trend_spotter_library
    const result = await pool.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 't_trend_spotter_library'
      ORDER BY ordinal_position
    `);
    
    console.log('t_trend_spotter_library columns:');
    result.rows.forEach(row => {
      console.log(`  ${row.column_name}: ${row.data_type}`);
    });
    
    // Get one sample row to see actual structure
    const sample = await pool.query('SELECT * FROM t_trend_spotter_library LIMIT 1');
    if (sample.rows.length > 0) {
      console.log('\nSample row keys:');
      console.log(Object.keys(sample.rows[0]));
    }
    
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

checkSchema();










