const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkAccount() {
  try {
    // Check different account ID formats
    const accountIds = ['314266798378', 'act_1000000000000001', '314266798378'];
    
    for (const accountId of accountIds) {
      console.log(`\n🔍 Checking account: ${accountId}`);
      
      // Check if account exists in t_ad
      const adQuery = `
        SELECT COUNT(*) as count, 
               COUNT(DISTINCT asset_id) as asset_count
        FROM t_ad 
        WHERE raw_account_id = $1
      `;
      const adResult = await pool.query(adQuery, [accountId]);
      console.log(`  📊 Ads: ${adResult.rows[0].count}, Assets: ${adResult.rows[0].asset_count}`);
      
      // Check assets with image labelings
      const imageQuery = `
        SELECT COUNT(DISTINCT a.asset_id) as count
        FROM t_ad a
        INNER JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
        WHERE a.raw_account_id = $1
          AND a.asset_id IS NOT NULL
      `;
      const imageResult = await pool.query(imageQuery, [accountId]);
      console.log(`  🖼️  Assets with image labels: ${imageResult.rows[0].count}`);
      
      // Check assets with video labelings
      const videoQuery = `
        SELECT COUNT(DISTINCT a.asset_id) as count
        FROM t_ad a
        INNER JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
        WHERE a.raw_account_id = $1
          AND a.asset_id IS NOT NULL
      `;
      const videoResult = await pool.query(videoQuery, [accountId]);
      console.log(`  🎥 Assets with video labels: ${videoResult.rows[0].count}`);
      
      // Get sample account IDs containing the number
      if (accountId === '314266798378') {
        const sampleQuery = `
          SELECT DISTINCT raw_account_id,
                 (SELECT COUNT(*) FROM t_ad WHERE raw_account_id = a.raw_account_id) as ad_count
          FROM t_ad a
          WHERE raw_account_id LIKE '%314266798378%'
          LIMIT 10
        `;
        const sampleResult = await pool.query(sampleQuery);
        console.log(`  📋 Matching account IDs with ad counts:`, sampleResult.rows.map(r => `${r.raw_account_id} (${r.ad_count} ads)`));
      }
    }
    
    // Get all unique account IDs (first 10)
    const allAccountsQuery = `
      SELECT DISTINCT raw_account_id 
      FROM t_ad 
      ORDER BY raw_account_id
      LIMIT 10
    `;
    const allAccountsResult = await pool.query(allAccountsQuery);
    console.log(`\n📋 Sample account IDs in database:`, allAccountsResult.rows.map(r => r.raw_account_id));
    
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await pool.end();
  }
}

checkAccount();

