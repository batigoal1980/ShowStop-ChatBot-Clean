const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Get account ID from command line args or use default
const accountId = process.argv[2] || '${accountId}';

async function analyzeDashboardMetrics() {
  try {
    console.log(`🔍 Analyzing database schema for dashboard metrics (Account: ${accountId})...\n`);

    // Get all tables
    const tablesQuery = `
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `;
    
    const tablesResult = await pool.query(tablesQuery);
    const tableNames = tablesResult.rows.map(row => row.table_name);
    
    console.log(`📊 Found ${tableNames.length} tables:\n${tableNames.join(', ')}\n`);

    // Analyze key tables for metrics
    const keyTables = [
      't_ad_daily_performance',
      't_ad_summary_performance', 
      't_ad_campaign_daily_performance',
      't_ad_campaign_summary_performance',
      't_ad_account_daily_performance',
      't_ad_account_summary_performance',
      't_ad_image_labelings',
      't_ad_video_labelings',
      't_ad_opportunity_v3_ad_metrics'
    ];

    console.log('📈 Available Metrics (Performance Tables):\n');
    
    for (const table of keyTables) {
      if (tableNames.includes(table)) {
        const columnsQuery = `
          SELECT column_name, data_type, is_nullable
          FROM information_schema.columns 
          WHERE table_name = $1 
          AND table_schema = 'public'
          ORDER BY ordinal_position;
        `;
        
        const columnsResult = await pool.query(columnsQuery, [table]);
        const numericColumns = columnsResult.rows.filter(col => 
          col.data_type.includes('int') || 
          col.data_type.includes('numeric') || 
          col.data_type.includes('decimal') ||
          col.data_type.includes('float') ||
          col.data_type.includes('real')
        );
        
        const textColumns = columnsResult.rows.filter(col => 
          col.data_type.includes('char') || 
          col.data_type.includes('text') ||
          col.data_type.includes('varchar')
        );

        console.log(`\n📋 ${table}:`);
        if (numericColumns.length > 0) {
          console.log(`  📊 Metrics: ${numericColumns.map(col => col.column_name).join(', ')}`);
        }
        if (textColumns.length > 0) {
          console.log(`  🏷️  Features: ${textColumns.map(col => col.column_name).join(', ')}`);
        }
      }
    }

    // Analyze image and video features
    console.log('\n🎨 Image Features (t_ad_image_labelings):\n');
    const imageFeaturesQuery = `
      SELECT column_name, data_type
      FROM information_schema.columns 
      WHERE table_name = 't_ad_image_labelings' 
      AND table_schema = 'public'
      AND column_name LIKE 'f_%'
      ORDER BY column_name;
    `;
    
    const imageFeaturesResult = await pool.query(imageFeaturesQuery);
    const imageFeatures = imageFeaturesResult.rows.map(row => row.column_name);
    console.log(`Found ${imageFeatures.length} image features: ${imageFeatures.join(', ')}`);

    console.log('\n🎥 Video Features (t_ad_video_labelings):\n');
    const videoFeaturesQuery = `
      SELECT column_name, data_type
      FROM information_schema.columns 
      WHERE table_name = 't_ad_video_labelings' 
      AND table_schema = 'public'
      AND column_name LIKE 'cf_%'
      ORDER BY column_name;
    `;
    
    const videoFeaturesResult = await pool.query(videoFeaturesQuery);
    const videoFeatures = videoFeaturesResult.rows.map(row => row.column_name);
    console.log(`Found ${videoFeatures.length} video features: ${videoFeatures.join(', ')}`);

    // Get sample data for top features
    console.log('\n📊 Sample Feature Data (Top 20 by count):\n');
    
    // Image features with counts
    for (const feature of imageFeatures.slice(0, 10)) {
      const countQuery = `
        SELECT COUNT(*) as count, 
               COUNT(*) FILTER (WHERE ${feature} = 1) as has_feature
        FROM t_ad_image_labelings 
        WHERE raw_account_id = '${accountId}'
        LIMIT 1;
      `;
      
      try {
        const countResult = await pool.query(countQuery);
        const { count, has_feature } = countResult.rows[0];
        const percentage = count > 0 ? ((has_feature / count) * 100).toFixed(1) : 0;
        console.log(`  ${feature}: ${has_feature}/${count} ads (${percentage}%)`);
      } catch (error) {
        console.log(`  ${feature}: Error querying`);
      }
    }

    // Video features with counts
    for (const feature of videoFeatures.slice(0, 10)) {
      const countQuery = `
        SELECT COUNT(*) as count, 
               COUNT(*) FILTER (WHERE ${feature} = 1) as has_feature
        FROM t_ad_video_labelings 
        WHERE raw_account_id = '${accountId}'
        LIMIT 1;
      `;
      
      try {
        const countResult = await pool.query(countQuery);
        const { count, has_feature } = countResult.rows[0];
        const percentage = count > 0 ? ((has_feature / count) * 100).toFixed(1) : 0;
        console.log(`  ${feature}: ${has_feature}/${count} ads (${percentage}%)`);
      } catch (error) {
        console.log(`  ${feature}: Error querying`);
      }
    }

    // Get available metrics with sample values
    console.log('\n📈 Available Performance Metrics:\n');
    const metricsQuery = `
      SELECT 
        'impressions' as metric, COUNT(*) as count, AVG(impressions) as avg_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}'
      UNION ALL
      SELECT 
        'clicks' as metric, COUNT(*) as count, AVG(clicks) as avg_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}'
      UNION ALL
      SELECT 
        'spend' as metric, COUNT(*) as count, AVG(spend) as avg_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}'
      UNION ALL
      SELECT 
        'purchases' as metric, COUNT(*) as count, AVG(purchases) as avg_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}'
      UNION ALL
      SELECT 
        'purchase_value' as metric, COUNT(*) as count, AVG(purchase_value) as avg_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}'
      LIMIT 5;
    `;
    
    const metricsResult = await pool.query(metricsQuery);
    metricsResult.rows.forEach(row => {
      console.log(`  ${row.metric}: ${row.count} records, avg: ${parseFloat(row.avg_value).toFixed(2)}`);
    });

  } catch (error) {
    console.error('❌ Error analyzing dashboard metrics:', error);
  } finally {
    await pool.end();
  }
}

analyzeDashboardMetrics(); 