const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function clearTodaysCache() {
  let client;
  
  try {
    console.log('🔌 Connecting to database...');
    client = await pool.connect();
    console.log('✅ Connected successfully!\n');
    
    // Get today's date in PST timezone
    const todayQuery = `SELECT DATE(NOW() AT TIME ZONE 'America/Los_Angeles') as today_date`;
    const todayResult = await client.query(todayQuery);
    const todayDate = todayResult.rows[0].today_date;
    console.log(`📅 Today's date (PST): ${todayDate}\n`);
    
    // Clear today's analysis cache
    console.log('🧹 Clearing today\'s analysis cache (t_daily_analysis_cache)...');
    const analysisCacheQuery = `
      DELETE FROM t_daily_analysis_cache 
      WHERE analysis_date = DATE(NOW() AT TIME ZONE 'America/Los_Angeles')
         OR analysis_date = DATE(NOW() AT TIME ZONE 'America/Los_Angeles') + INTERVAL '1 day'
      RETURNING account_id, analysis_type, analysis_date, created_at
    `;
    const analysisResult = await client.query(analysisCacheQuery);
    console.log(`   ✅ Deleted ${analysisResult.rows.length} analysis cache entries`);
    
    if (analysisResult.rows.length > 0) {
      console.log('   📋 Deleted entries:');
      analysisResult.rows.slice(0, 5).forEach(row => {
        console.log(`      - ${row.analysis_type} for account ${row.account_id} (created: ${row.created_at})`);
      });
      if (analysisResult.rows.length > 5) {
        console.log(`      ... and ${analysisResult.rows.length - 5} more`);
      }
    }
    
    // Clear today's AI summary cache
    console.log('\n🧹 Clearing today\'s AI summary cache (t_ai_summary_cache)...');
    const aiSummaryQuery = `
      DELETE FROM t_ai_summary_cache 
      WHERE DATE(created_at AT TIME ZONE 'America/Los_Angeles') = DATE(NOW() AT TIME ZONE 'America/Los_Angeles')
         OR DATE(created_at AT TIME ZONE 'America/Los_Angeles') = DATE(NOW() AT TIME ZONE 'America/Los_Angeles') + INTERVAL '1 day'
      RETURNING account_id, report_type, created_at
    `;
    const aiSummaryResult = await client.query(aiSummaryQuery);
    console.log(`   ✅ Deleted ${aiSummaryResult.rows.length} AI summary cache entries`);
    
    if (aiSummaryResult.rows.length > 0) {
      console.log('   📋 Deleted entries:');
      aiSummaryResult.rows.slice(0, 5).forEach(row => {
        console.log(`      - ${row.report_type} for account ${row.account_id} (created: ${row.created_at})`);
      });
      if (aiSummaryResult.rows.length > 5) {
        console.log(`      ... and ${aiSummaryResult.rows.length - 5} more`);
      }
    }
    
    const totalDeleted = analysisResult.rows.length + aiSummaryResult.rows.length;
    console.log(`\n✨ Successfully cleared ${totalDeleted} cache entries from today!`);
    console.log('   💡 The next time you view reports, they will be regenerated fresh.\n');
    
  } catch (error) {
    console.error('❌ Error clearing cache:', error);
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
  clearTodaysCache()
    .then(() => {
      console.log('✅ Script completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n❌ Script failed:', error);
      process.exit(1);
    });
}

module.exports = { clearTodaysCache };

