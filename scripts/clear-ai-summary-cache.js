const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function clearAISummaryCache() {
  let client;
  
  try {
    console.log('🔌 Connecting to database...');
    client = await pool.connect();
    console.log('✅ Connected successfully!\n');
    
    // Clear ALL AI summary cache
    console.log('🧹 Clearing ALL AI summary cache (t_ai_summary_cache)...');
    const aiSummaryQuery = `
      DELETE FROM t_ai_summary_cache 
      RETURNING account_id, report_type, created_at
    `;
    const aiSummaryResult = await client.query(aiSummaryQuery);
    console.log(`   ✅ Deleted ${aiSummaryResult.rows.length} AI summary cache entries`);
    
    if (aiSummaryResult.rows.length > 0) {
      console.log('   📋 Deleted entries:');
      aiSummaryResult.rows.slice(0, 10).forEach(row => {
        console.log(`      - ${row.report_type} for account ${row.account_id} (created: ${row.created_at})`);
      });
      if (aiSummaryResult.rows.length > 10) {
        console.log(`      ... and ${aiSummaryResult.rows.length - 10} more`);
      }
    }
    
    console.log(`\n✨ Successfully cleared ${aiSummaryResult.rows.length} AI summary cache entries!`);
    console.log('   💡 The next time you view reports, AI summaries will be regenerated fresh.\n');
    
  } catch (error) {
    console.error('❌ Error clearing AI summary cache:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

// Run the script if executed directly
if (require.main === module) {
  clearAISummaryCache()
    .then(() => {
      console.log('✅ Script completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { clearAISummaryCache };


