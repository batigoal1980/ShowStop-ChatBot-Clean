const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkCreativeTables() {
  try {
    console.log('🔍 Checking what creative labeling tables exist...\n');

    // First, let's see all tables in the database
    const tablesQuery = `
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND (table_name LIKE '%label%' OR table_name LIKE '%creative%' OR table_name LIKE '%image%' OR table_name LIKE '%video%')
      ORDER BY table_name;
    `;
    
    const tablesResult = await pool.query(tablesQuery);
    console.log('📋 Tables with creative/labeling keywords:');
    tablesResult.rows.forEach(row => {
      console.log(`   - ${row.table_name}`);
    });

    // Check all tables that might contain creative data
    const allTablesQuery = `
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `;
    
    const allTablesResult = await pool.query(allTablesQuery);
    console.log('\n📋 All tables in database:');
    allTablesResult.rows.forEach(row => {
      console.log(`   - ${row.table_name}`);
    });

    // Let's check if t_ad_image_labelings and t_ad_video_labelings exist
    console.log('\n🔍 Checking specific labeling tables...');
    
    const checkImageTable = `
      SELECT COUNT(*) as total_records, 
             COUNT(DISTINCT raw_account_id) as unique_accounts,
             COUNT(DISTINCT raw_asset_id) as unique_assets
      FROM t_ad_image_labelings;
    `;
    
    try {
      const imageResult = await pool.query(checkImageTable);
      console.log(`✅ t_ad_image_labelings: ${imageResult.rows[0].total_records} records, ${imageResult.rows[0].unique_accounts} accounts, ${imageResult.rows[0].unique_assets} assets`);
      
      // Show sample account IDs
      const sampleAccountsQuery = `
        SELECT DISTINCT raw_account_id 
        FROM t_ad_image_labelings 
        LIMIT 5;
      `;
      const sampleAccounts = await pool.query(sampleAccountsQuery);
      console.log('   Sample account IDs:');
      sampleAccounts.rows.forEach(row => {
        console.log(`     - ${row.raw_account_id}`);
      });
      
    } catch (error) {
      console.log(`❌ t_ad_image_labelings: ${error.message}`);
    }

    const checkVideoTable = `
      SELECT COUNT(*) as total_records, 
             COUNT(DISTINCT raw_account_id) as unique_accounts,
             COUNT(DISTINCT raw_asset_id) as unique_assets
      FROM t_ad_video_labelings;
    `;
    
    try {
      const videoResult = await pool.query(checkVideoTable);
      console.log(`✅ t_ad_video_labelings: ${videoResult.rows[0].total_records} records, ${videoResult.rows[0].unique_accounts} accounts, ${videoResult.rows[0].unique_assets} assets`);
      
      // Show sample account IDs
      const sampleAccountsQuery = `
        SELECT DISTINCT raw_account_id 
        FROM t_ad_video_labelings 
        LIMIT 5;
      `;
      const sampleAccounts = await pool.query(sampleAccountsQuery);
      console.log('   Sample account IDs:');
      sampleAccounts.rows.forEach(row => {
        console.log(`     - ${row.raw_account_id}`);
      });
      
    } catch (error) {
      console.log(`❌ t_ad_video_labelings: ${error.message}`);
    }

    // Let's also check what account IDs exist in performance data vs creative data
    console.log('\n🔍 Comparing account IDs between performance and creative data...');
    
    const performanceAccountsQuery = `
      SELECT DISTINCT raw_account_id 
      FROM t_ad_daily_performance 
      ORDER BY raw_account_id
      LIMIT 10;
    `;
    
    const performanceAccounts = await pool.query(performanceAccountsQuery);
    console.log('📊 Performance data account IDs:');
    performanceAccounts.rows.forEach(row => {
      console.log(`   - ${row.raw_account_id}`);
    });

    // Check if there's any overlap
    const overlapQuery = `
      SELECT DISTINCT p.raw_account_id
      FROM t_ad_daily_performance p
      WHERE EXISTS (
        SELECT 1 FROM t_ad_image_labelings il 
        WHERE il.raw_account_id = p.raw_account_id
      ) OR EXISTS (
        SELECT 1 FROM t_ad_video_labelings vl 
        WHERE vl.raw_account_id = p.raw_account_id
      )
      LIMIT 5;
    `;
    
    try {
      const overlapResult = await pool.query(overlapQuery);
      console.log('\n🔗 Account IDs with both performance AND creative data:');
      if (overlapResult.rows.length > 0) {
        overlapResult.rows.forEach(row => {
          console.log(`   - ${row.raw_account_id}`);
        });
      } else {
        console.log('   ❌ No accounts found with both performance and creative data');
      }
    } catch (error) {
      console.log(`❌ Overlap check failed: ${error.message}`);
    }

  } catch (error) {
    console.error('💥 Script failed:', error);
  } finally {
    await pool.end();
  }
}

checkCreativeTables();
