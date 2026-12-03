const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkAllLabelingTables() {
  try {
    console.log('🔍 Checking ALL possible labeling table variations...\n');

    // Check for different naming patterns
    const possibleTables = [
      't_ad_image_labelings',
      't_ad_video_labelings', 
      'image_labeling',
      'video_labeling',
      'image_labelings',
      'video_labelings',
      't_image_labeling',
      't_video_labeling',
      't_image_labelings',
      't_video_labelings',
      'ad_image_labeling',
      'ad_video_labeling',
      'ad_image_labelings',
      'ad_video_labelings'
    ];

    console.log('📋 Checking each possible table name...');
    
    for (const tableName of possibleTables) {
      try {
        const query = `
          SELECT COUNT(*) as total_records, 
                 COUNT(DISTINCT raw_account_id) as unique_accounts,
                 COUNT(DISTINCT raw_asset_id) as unique_assets
          FROM ${tableName};
        `;
        
        const result = await pool.query(query);
        console.log(`✅ ${tableName}: ${result.rows[0].total_records} records, ${result.rows[0].unique_accounts} accounts, ${result.rows[0].unique_assets} assets`);
        
        // If we find a table with significant data, show sample columns
        if (result.rows[0].total_records > 1000) {
          const columnsQuery = `
            SELECT column_name, data_type
            FROM information_schema.columns 
            WHERE table_name = '${tableName}' 
            AND table_schema = 'public'
            AND (column_name LIKE 'f_%' OR column_name LIKE 'cf_%')
            ORDER BY column_name
            LIMIT 10;
          `;
          
          const columnsResult = await pool.query(columnsQuery);
          console.log(`   Sample creative features (${columnsResult.rows.length} shown):`);
          columnsResult.rows.forEach(col => {
            console.log(`     - ${col.column_name} (${col.data_type})`);
          });
        }
        
      } catch (error) {
        console.log(`❌ ${tableName}: Table does not exist`);
      }
    }

    // Let's also search for any table containing 'label' in the name
    console.log('\n🔍 Searching for ALL tables containing "label"...');
    const labelTablesQuery = `
      SELECT table_name, 
             (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = t.table_name AND table_schema = 'public') as column_count
      FROM information_schema.tables t
      WHERE table_schema = 'public' 
      AND table_name ILIKE '%label%'
      ORDER BY table_name;
    `;
    
    const labelTablesResult = await pool.query(labelTablesQuery);
    console.log('📊 All tables containing "label":');
    for (const row of labelTablesResult.rows) {
      console.log(`   - ${row.table_name} (${row.column_count} columns)`);
      
      // Get record count for each table
      try {
        const countQuery = `SELECT COUNT(*) as count FROM ${row.table_name};`;
        const countResult = await pool.query(countQuery);
        console.log(`     Records: ${countResult.rows[0].count}`);
      } catch (error) {
        console.log(`     Records: Error counting`);
      }
    }

    // Let's also check for tables with creative feature columns (f_ or cf_ prefixes)
    console.log('\n🎨 Searching for tables with creative feature columns (f_ or cf_ prefixes)...');
    const featureTablesQuery = `
      SELECT DISTINCT table_name,
             COUNT(*) as feature_column_count
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND (column_name LIKE 'f_%' OR column_name LIKE 'cf_%')
      GROUP BY table_name
      ORDER BY feature_column_count DESC;
    `;
    
    const featureTablesResult = await pool.query(featureTablesQuery);
    console.log('🎯 Tables with creative feature columns:');
    for (const row of featureTablesResult.rows) {
      console.log(`   - ${row.table_name}: ${row.feature_column_count} feature columns`);
      
      // Get record count
      try {
        const countQuery = `SELECT COUNT(*) as count FROM ${row.table_name};`;
        const countResult = await pool.query(countQuery);
        console.log(`     Records: ${countResult.rows[0].count}`);
        
        // Show sample feature columns
        const sampleFeaturesQuery = `
          SELECT column_name, data_type
          FROM information_schema.columns 
          WHERE table_name = '${row.table_name}' 
          AND table_schema = 'public'
          AND (column_name LIKE 'f_%' OR column_name LIKE 'cf_%')
          ORDER BY column_name
          LIMIT 5;
        `;
        
        const sampleFeaturesResult = await pool.query(sampleFeaturesQuery);
        console.log(`     Sample features:`);
        sampleFeaturesResult.rows.forEach(col => {
          console.log(`       - ${col.column_name} (${col.data_type})`);
        });
        
      } catch (error) {
        console.log(`     Records: Error counting`);
      }
      console.log('');
    }

  } catch (error) {
    console.error('💥 Script failed:', error);
  } finally {
    await pool.end();
  }
}

checkAllLabelingTables();
