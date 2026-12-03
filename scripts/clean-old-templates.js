require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function cleanOldTemplates() {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    // Find old templates (those without the new structure fields)
    // Old templates would have pattern_strength, sound_tt, etc. but not hook, trend_type, etc.
    const findOldTemplates = await client.query(`
      SELECT id, trend_name, created_at, status
      FROM t_trend_spotter_templates
      WHERE hook IS NULL 
         OR trend_type IS NULL 
         OR trend_anchor IS NULL 
         OR template IS NULL
      ORDER BY created_at DESC
    `);
    
    console.log(`Found ${findOldTemplates.rows.length} old templates to delete:`);
    findOldTemplates.rows.forEach(t => {
      console.log(`  - ID: ${t.id}, Name: "${t.trend_name}", Status: ${t.status}, Created: ${t.created_at}`);
    });
    
    if (findOldTemplates.rows.length === 0) {
      console.log('\n✅ No old templates found. All templates use the new structure.');
      await client.query('COMMIT');
      return;
    }
    
    // Delete old templates
    const deleteResult = await client.query(`
      DELETE FROM t_trend_spotter_templates
      WHERE hook IS NULL 
         OR trend_type IS NULL 
         OR trend_anchor IS NULL 
         OR template IS NULL
      RETURNING id, trend_name
    `);
    
    console.log(`\n✅ Deleted ${deleteResult.rows.length} old templates:`);
    deleteResult.rows.forEach(t => {
      console.log(`  - ID: ${t.id}, Name: "${t.trend_name}"`);
    });
    
    await client.query('COMMIT');
    console.log('\n✅ Cleanup completed successfully.');
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error cleaning old templates:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Run cleanup
cleanOldTemplates()
  .then(() => {
    console.log('\n✅ Script completed.');
    process.exit(0);
  })
  .catch(err => {
    console.error('\n❌ Script failed:', err);
    process.exit(1);
  });

