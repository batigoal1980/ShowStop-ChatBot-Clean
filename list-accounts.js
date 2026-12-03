#!/usr/bin/env node
// Quick script to list all active accounts

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function listAccounts() {
  try {
    console.log('📊 Active Accounts (Last 7 Days, Min $50 spend):');
    console.log('=' * 50);
    
    const result = await pool.query(`
      SELECT 
        adp.raw_account_id,
        acc.name as account_name,
        ROUND(SUM(adp.spend)::numeric, 2) as total_spend_7d,
        COUNT(DISTINCT a.raw_ad_id) as total_ads,
        COUNT(DISTINCT CASE 
          WHEN (il.f_headline IS NOT NULL AND LENGTH(TRIM(il.f_headline)) > 10) 
            OR (il.f_primary_text IS NOT NULL AND LENGTH(TRIM(il.f_primary_text)) > 10)
            OR (vl.cf_audio_text_content IS NOT NULL AND LENGTH(TRIM(vl.cf_audio_text_content)) > 10)
          THEN a.raw_ad_id END
        ) as ads_with_content
      FROM t_ad_daily_performance adp
      JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id  
      LEFT JOIN t_ad_account acc ON acc.raw_account_id = adp.raw_account_id
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = adp.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = adp.raw_account_id AND vl.clip_sno = 1
      WHERE adp.date >= CURRENT_DATE - INTERVAL '7 days'
      GROUP BY adp.raw_account_id, acc.name
      HAVING SUM(adp.spend) >= 50 
        AND COUNT(DISTINCT CASE 
          WHEN (il.f_headline IS NOT NULL AND LENGTH(TRIM(il.f_headline)) > 10) 
            OR (il.f_primary_text IS NOT NULL AND LENGTH(TRIM(il.f_primary_text)) > 10)
            OR (vl.cf_audio_text_content IS NOT NULL AND LENGTH(TRIM(vl.cf_audio_text_content)) > 10)
          THEN a.raw_ad_id END
        ) >= 5
      ORDER BY total_spend_7d DESC
    `);
    
    result.rows.forEach((account, index) => {
      console.log(`${(index + 1).toString().padStart(2)}. ${account.account_name || 'Unknown'}`);
      console.log(`    ID: ${account.raw_account_id}`);
      console.log(`    Spend: $${parseFloat(account.total_spend_7d).toLocaleString()}`);
      console.log(`    Ads: ${account.total_ads} total, ${account.ads_with_content} with content`);
      console.log('');
    });
    
    const totalSpend = result.rows.reduce((sum, acc) => sum + parseFloat(acc.total_spend_7d), 0);
    console.log(`📈 Summary: ${result.rows.length} accounts, $${totalSpend.toLocaleString()} total spend`);
    
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await pool.end();
  }
}

listAccounts();
