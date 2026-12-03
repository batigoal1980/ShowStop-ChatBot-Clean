const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function clearCacheForAccount(accountId, analysisType = null) {
  try {
    console.log(`🧹 Clearing cache for account: ${accountId}${analysisType ? ` (${analysisType})` : ''}`);
    
    // Clear cache entries for the account (optionally filtered by analysis type)
    let query, params;
    if (analysisType) {
      query = `
        DELETE FROM t_daily_analysis_cache 
        WHERE account_id = $1 AND analysis_type = $2
        RETURNING account_id, analysis_type, analysis_date, created_at
      `;
      params = [accountId, analysisType];
    } else {
      query = `
        DELETE FROM t_daily_analysis_cache 
        WHERE account_id = $1
        RETURNING account_id, analysis_type, analysis_date, created_at
      `;
      params = [accountId];
    }
    
    const result = await pool.query(query, params);

    console.log(`✅ Successfully cleared ${result.rows.length} cache entries for account ${accountId}`);
    
    if (result.rows.length > 0) {
      console.log('📋 Deleted entries:');
      result.rows.forEach((row, index) => {
        console.log(`  ${index + 1}. ${row.analysis_type} - ${row.analysis_date} (created: ${row.created_at})`);
      });
    } else {
      console.log('ℹ️  No cache entries found for this account');
    }
    
  } catch (error) {
    console.error('❌ Error clearing cache:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

// Get account ID and analysis type from command line arguments
const accountId = process.argv[2];
const analysisType = process.argv[3]; // Optional analysis type

if (!accountId) {
  console.error('❌ Please provide an account ID as an argument');
  console.log('Usage: node clear-cache.js <account_id> [analysis_type]');
  console.log('Examples:');
  console.log('  node clear-cache.js act_1000000000000002');
  console.log('  node clear-cache.js act_1000000000000002 top_performing_ads');
  process.exit(1);
}

clearCacheForAccount(accountId, analysisType)
  .then(() => {
    console.log('🎉 Cache clearing completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('💥 Cache clearing failed:', error.message);
    process.exit(1);
  });
