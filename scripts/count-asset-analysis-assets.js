#!/usr/bin/env node
/**
 * Count Asset Analysis assets that need to be analyzed
 */

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function countAssets(accountId, daysBack = 30) {
  const startTime = Date.now();
  
  // Optimized query using CTEs for better performance
  const query = `
    WITH recent_ads AS (
      SELECT DISTINCT a.asset_id
      FROM t_ad a
      INNER JOIN t_ad_daily_performance p ON p.raw_ad_id = a.raw_ad_id
      WHERE a.raw_account_id = $1
        AND p.raw_account_id = $1
        AND a.asset_id IS NOT NULL
        AND p.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${daysBack} days'
    ),
    assets_with_media AS (
      SELECT DISTINCT ra.asset_id
      FROM recent_ads ra
      WHERE EXISTS (
        SELECT 1 FROM t_ad_image_labelings il
        WHERE il.raw_asset_id = ra.asset_id AND il.raw_account_id = $1
      ) OR EXISTS (
        SELECT 1 FROM t_ad_video_labelings vl
        WHERE vl.raw_asset_id = ra.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
      )
    ),
    unanalyzed_assets AS (
      SELECT awm.asset_id
      FROM assets_with_media awm
      WHERE NOT EXISTS (
        SELECT 1 FROM t_asset_analysis fbaa
        WHERE fbaa.asset_id = awm.asset_id AND fbaa.account_id = $1
      )
    )
    SELECT 
      COUNT(DISTINCT ua.asset_id) as asset_count,
      COUNT(DISTINCT CASE WHEN il.raw_asset_id IS NOT NULL THEN ua.asset_id END) as image_count,
      COUNT(DISTINCT CASE WHEN vl.raw_asset_id IS NOT NULL THEN ua.asset_id END) as video_count
    FROM unanalyzed_assets ua
    LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = ua.asset_id AND il.raw_account_id = $1
    LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = ua.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
  `;

  const result = await pool.query(query, [accountId]);
  const duration = Date.now() - startTime;
  console.log(`  ⏱️  Query took ${duration}ms`);
  
  return result.rows[0];
}

async function main() {
  const overallStart = Date.now();
  const accounts = [
    { id: 'act_1000000000000001', name: 'Account 1 (Original)' },
    { id: 'act_1000000000000003', name: 'Account 2' },
    { id: 'act_1000000000000006', name: 'Account 3' }
  ];

  const daysBack = parseInt(process.argv[2]) || 90;
  console.log(`📊 Counting Asset Analysis assets for last ${daysBack} days...\n`);

  for (const account of accounts) {
    try {
      const stats = await countAssets(account.id, daysBack);
      console.log(`${account.name} (${account.id}):`);
      console.log(`  Total assets to analyze: ${stats.asset_count}`);
      console.log(`  - Images: ${stats.image_count}`);
      console.log(`  - Videos: ${stats.video_count}`);
      console.log('');
    } catch (error) {
      console.error(`❌ Error counting assets for ${account.name}:`, error.message);
    }
  }

  const overallDuration = Date.now() - overallStart;
  console.log(`⏱️  Total time: ${overallDuration}ms (${(overallDuration / 1000).toFixed(2)}s)`);

  await pool.end();
}

if (require.main === module) {
  main()
    .then(() => {
      console.log('✅ Counting completed!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('💥 Error:', error);
      process.exit(1);
    });
}

module.exports = { countAssets };

