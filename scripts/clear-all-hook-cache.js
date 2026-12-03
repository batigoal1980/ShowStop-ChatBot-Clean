#!/usr/bin/env node

const { Pool } = require('pg');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function clearAllHookCache() {
  try {
    console.log('🧹 Clearing all hook analysis cache entries across all accounts...');
    
    // Delete all hook_analysis cache entries
    const query = `
      DELETE FROM t_daily_analysis_cache 
      WHERE analysis_type = 'hook_analysis'
      RETURNING account_id, analysis_type, analysis_date, created_at
    `;
    
    const result = await pool.query(query);

    console.log(`✅ Successfully cleared ${result.rows.length} hook analysis cache entries`);
    
    if (result.rows.length > 0) {
      // Group by account
      const byAccount = result.rows.reduce((acc, row) => {
        if (!acc[row.account_id]) {
          acc[row.account_id] = [];
        }
        acc[row.account_id].push(row);
        return acc;
      }, {});

      console.log('\n📋 Deleted entries by account:');
      Object.entries(byAccount).forEach(([accountId, entries]) => {
        console.log(`\n  Account: ${accountId} (${entries.length} entries)`);
        entries.forEach((row, index) => {
          console.log(`    ${index + 1}. ${row.analysis_date} (created: ${row.created_at})`);
        });
      });
    } else {
      console.log('ℹ️  No hook analysis cache entries found');
    }
    
  } catch (error) {
    console.error('❌ Error clearing cache:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

clearAllHookCache()
  .then(() => {
    console.log('\n🎉 Hook analysis cache clearing completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('💥 Cache clearing failed:', error.message);
    process.exit(1);
  });

