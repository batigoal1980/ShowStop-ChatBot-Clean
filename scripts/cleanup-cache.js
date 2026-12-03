#!/usr/bin/env node

const { Pool } = require('pg');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function cleanupBadCacheEntries() {
  try {
    console.log('🔍 Checking for bad cache entries...');
    
    // First, let's see what we have for product breakdown (URL clustering)
    const urlClusteringQuery = `
      SELECT 
        id,
        account_id,
        analysis_type,
        analysis_date,
        date_range_days,
        ad_name_filter,
        analysis_data,
        created_at,
        data_size_bytes
      FROM t_daily_analysis_cache 
      WHERE analysis_type = 'generic_url_clustering'
      ORDER BY created_at DESC
    `;
    
    const urlResults = await pool.query(urlClusteringQuery);
    console.log(`📊 Found ${urlResults.rows.length} URL clustering cache entries`);
    
    let badEntries = [];
    
    for (const entry of urlResults.rows) {
      console.log(`\n🔍 Checking entry ${entry.id}:`);
      console.log(`   Account: ${entry.account_id}`);
      console.log(`   Date: ${entry.analysis_date}`);
      console.log(`   Size: ${entry.data_size_bytes} bytes`);
      console.log(`   Created: ${entry.created_at}`);
      
      try {
        const analysisData = typeof entry.analysis_data === 'string' 
          ? JSON.parse(entry.analysis_data) 
          : entry.analysis_data;
        
        // Check if the data is bad/empty
        const isBad = (
          !analysisData ||
          !analysisData.success ||
          !analysisData.clusters ||
          !Array.isArray(analysisData.clusters) ||
          analysisData.clusters.length === 0 ||
          (analysisData.clusters.length > 0 && analysisData.clusters.every(cluster => 
            !cluster.ads || !Array.isArray(cluster.ads) || cluster.ads.length === 0
          ))
        );
        
        if (isBad) {
          console.log(`   ❌ BAD ENTRY: Empty or invalid data`);
          badEntries.push(entry.id);
        } else {
          const totalAds = analysisData.clusters.reduce((sum, cluster) => 
            sum + (cluster.ads ? cluster.ads.length : 0), 0
          );
          console.log(`   ✅ GOOD ENTRY: ${analysisData.clusters.length} clusters, ${totalAds} total ads`);
        }
        
      } catch (parseError) {
        console.log(`   ❌ BAD ENTRY: JSON parse error - ${parseError.message}`);
        badEntries.push(entry.id);
      }
    }
    
    // Also check copy clustering for comparison
    const copyClusteringQuery = `
      SELECT 
        id,
        account_id,
        analysis_type,
        analysis_date,
        date_range_days,
        ad_name_filter,
        analysis_data,
        created_at,
        data_size_bytes
      FROM t_daily_analysis_cache 
      WHERE analysis_type = 'generic_copy_clustering'
      ORDER BY created_at DESC
      LIMIT 5
    `;
    
    const copyResults = await pool.query(copyClusteringQuery);
    console.log(`\n📊 Found ${copyResults.rows.length} copy clustering cache entries (showing first 5)`);
    
    for (const entry of copyResults.rows) {
      console.log(`\n🔍 Copy entry ${entry.id}:`);
      console.log(`   Account: ${entry.account_id}`);
      console.log(`   Size: ${entry.data_size_bytes} bytes`);
      
      try {
        const analysisData = typeof entry.analysis_data === 'string' 
          ? JSON.parse(entry.analysis_data) 
          : entry.analysis_data;
        
        const isBad = (
          !analysisData ||
          !analysisData.success ||
          !analysisData.clusters ||
          !Array.isArray(analysisData.clusters) ||
          analysisData.clusters.length === 0
        );
        
        if (isBad) {
          console.log(`   ❌ BAD ENTRY: Empty or invalid data`);
          badEntries.push(entry.id);
        } else {
          const totalAds = analysisData.clusters.reduce((sum, cluster) => 
            sum + (cluster.ads ? cluster.ads.length : 0), 0
          );
          console.log(`   ✅ GOOD ENTRY: ${analysisData.clusters.length} clusters, ${totalAds} total ads`);
        }
        
      } catch (parseError) {
        console.log(`   ❌ BAD ENTRY: JSON parse error - ${parseError.message}`);
        badEntries.push(entry.id);
      }
    }
    
    console.log(`\n📋 Summary:`);
    console.log(`   Total bad entries found: ${badEntries.length}`);
    
    if (badEntries.length > 0) {
      console.log(`\n🗑️  Bad entry IDs: ${badEntries.join(', ')}`);
      
      // Ask for confirmation before deleting
      const readline = require('readline');
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
      });
      
      rl.question('\n❓ Do you want to delete these bad entries? (y/N): ', async (answer) => {
        if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
          console.log('\n🗑️  Deleting bad entries...');
          
          const deleteQuery = `
            DELETE FROM t_daily_analysis_cache 
            WHERE id = ANY($1)
            RETURNING id, account_id, analysis_type, created_at
          `;
          
          const deleteResult = await pool.query(deleteQuery, [badEntries]);
          console.log(`✅ Deleted ${deleteResult.rows.length} bad cache entries:`);
          
          deleteResult.rows.forEach(row => {
            console.log(`   - ID ${row.id}: ${row.analysis_type} for ${row.account_id} (${row.created_at})`);
          });
          
        } else {
          console.log('❌ Cleanup cancelled');
        }
        
        rl.close();
        await pool.end();
      });
      
    } else {
      console.log('✅ No bad entries found!');
      await pool.end();
    }
    
  } catch (error) {
    console.error('❌ Error during cache cleanup:', error);
    await pool.end();
    process.exit(1);
  }
}

// Run the cleanup
cleanupBadCacheEntries();
