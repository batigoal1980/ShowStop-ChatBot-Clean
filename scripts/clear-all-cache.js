const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function clearAllCache() {
  try {
    console.log('🧹 Clearing all cache entries...');
    
    const query = `
      DELETE FROM t_daily_analysis_cache 
      RETURNING account_id, analysis_type, analysis_date, created_at
    `;
    
    const result = await pool.query(query);

    console.log(`✅ Successfully cleared ${result.rows.length} cache entries`);

    if (result.rows.length > 0) {
      console.log('\n📋 Deleted entries by type:\n');
      const groupedByType = result.rows.reduce((acc, row) => {
        acc[row.analysis_type] = acc[row.analysis_type] || [];
        acc[row.analysis_type].push(row);
        return acc;
      }, {});

      for (const type in groupedByType) {
        console.log(`  ${type}: ${groupedByType[type].length} entries`);
      }
      console.log('');
      
      console.log('📋 Deleted entries by account:\n');
      const groupedByAccount = result.rows.reduce((acc, row) => {
        acc[row.account_id] = acc[row.account_id] || [];
        acc[row.account_id].push(row);
        return acc;
      }, {});

      for (const accountId in groupedByAccount) {
        console.log(`  Account ${accountId}: ${groupedByAccount[accountId].length} entries`);
      }
    } else {
      console.log('ℹ️  No cache entries found');
    }

  } catch (error) {
    console.error('❌ Error clearing cache:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

clearAllCache()
  .then(() => {
    console.log('\n🎉 Cache clearing completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Cache clearing failed:', error.message);
    process.exit(1);
  });

