const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function clearUrlClusteringCache() {
  try {
    console.log('🧹 Clearing all URL clustering cache entries...');
    
    const query = `
      DELETE FROM t_daily_analysis_cache 
      WHERE analysis_type LIKE 'generic_url_clustering%'
         OR analysis_type LIKE 'url_clustering%'
      RETURNING account_id, analysis_type, analysis_date, created_at
    `;
    
    const result = await pool.query(query);

    console.log(`✅ Successfully cleared ${result.rows.length} URL clustering cache entries`);

    if (result.rows.length > 0) {
      console.log('\n📋 Deleted entries by account:\n');
      const groupedByAccount = result.rows.reduce((acc, row) => {
        acc[row.account_id] = acc[row.account_id] || [];
        acc[row.account_id].push(row);
        return acc;
      }, {});

      for (const accountId in groupedByAccount) {
        console.log(`  Account: ${accountId} (${groupedByAccount[accountId].length} entries)`);
        groupedByAccount[accountId].forEach((row, index) => {
          console.log(`    ${index + 1}. ${row.analysis_date} (created: ${row.created_at})`);
        });
        console.log('');
      }
    } else {
      console.log('ℹ️  No URL clustering cache entries found');
    }

  } catch (error) {
    console.error('❌ Error clearing URL clustering cache:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

clearUrlClusteringCache()
  .then(() => {
    console.log('🎉 URL clustering cache clearing completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('💥 URL clustering cache clearing failed:', error.message);
    process.exit(1);
  });

