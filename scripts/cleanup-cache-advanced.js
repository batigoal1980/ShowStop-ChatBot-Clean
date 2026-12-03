#!/usr/bin/env node

const { Pool } = require('pg');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function advancedCacheCleanup() {
  try {
    console.log('🧹 Starting advanced cache cleanup...');
    
    // 1. Find entries with empty or invalid data
    const badDataQuery = `
      SELECT 
        id,
        account_id,
        analysis_type,
        analysis_date,
        created_at,
        data_size_bytes,
        analysis_data
      FROM t_daily_analysis_cache 
      WHERE analysis_type IN ('generic_url_clustering', 'generic_copy_clustering')
      ORDER BY created_at DESC
    `;
    
    const results = await pool.query(badDataQuery);
    console.log(`📊 Found ${results.rows.length} clustering cache entries to check`);
    
    let badEntries = [];
    let duplicateEntries = [];
    
    for (const entry of results.rows) {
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
          console.log(`❌ Bad entry ${entry.id}: ${entry.analysis_type} (${entry.data_size_bytes} bytes)`);
          badEntries.push(entry.id);
        }
        
      } catch (parseError) {
        console.log(`❌ Parse error entry ${entry.id}: ${entry.analysis_type} - ${parseError.message}`);
        badEntries.push(entry.id);
      }
    }
    
    // 2. Find duplicate entries (same account, type, date, filters)
    const duplicateQuery = `
      SELECT 
        account_id,
        analysis_type,
        analysis_date,
        date_range_days,
        ad_name_filter,
        COUNT(*) as count,
        ARRAY_AGG(id ORDER BY created_at DESC) as ids
      FROM t_daily_analysis_cache 
      WHERE analysis_type IN ('generic_url_clustering', 'generic_copy_clustering')
      GROUP BY account_id, analysis_type, analysis_date, date_range_days, ad_name_filter
      HAVING COUNT(*) > 1
    `;
    
    const duplicateResults = await pool.query(duplicateQuery);
    console.log(`\n📊 Found ${duplicateResults.rows.length} duplicate entry groups`);
    
    for (const group of duplicateResults.rows) {
      console.log(`🔄 Duplicate group: ${group.analysis_type} for ${group.account_id} (${group.count} entries)`);
      // Keep the newest, mark others for deletion
      const idsToDelete = group.ids.slice(1); // Remove the first (newest) one
      duplicateEntries.push(...idsToDelete);
    }
    
    // 3. Find very old entries (older than 7 days)
    const oldEntriesQuery = `
      SELECT id, analysis_type, account_id, created_at
      FROM t_daily_analysis_cache 
      WHERE analysis_type IN ('generic_url_clustering', 'generic_copy_clustering')
      AND created_at < NOW() - INTERVAL '7 days'
      ORDER BY created_at ASC
    `;
    
    const oldResults = await pool.query(oldEntriesQuery);
    console.log(`\n📊 Found ${oldResults.rows.length} old entries (older than 7 days)`);
    
    const oldEntries = oldResults.rows.map(row => row.id);
    
    // 4. Find entries with very small data size (likely errors)
    const smallEntriesQuery = `
      SELECT id, analysis_type, account_id, data_size_bytes
      FROM t_daily_analysis_cache 
      WHERE analysis_type IN ('generic_url_clustering', 'generic_copy_clustering')
      AND data_size_bytes < 1000
      ORDER BY data_size_bytes ASC
    `;
    
    const smallResults = await pool.query(smallEntriesQuery);
    console.log(`\n📊 Found ${smallResults.rows.length} entries with very small data size (< 1KB)`);
    
    const smallEntries = smallResults.rows.map(row => row.id);
    
    // Combine all entries to delete
    const allEntriesToDelete = [...new Set([...badEntries, ...duplicateEntries, ...oldEntries, ...smallEntries])];
    
    console.log(`\n📋 Cleanup Summary:`);
    console.log(`   Bad/empty entries: ${badEntries.length}`);
    console.log(`   Duplicate entries: ${duplicateEntries.length}`);
    console.log(`   Old entries (>7 days): ${oldEntries.length}`);
    console.log(`   Small entries (<1KB): ${smallEntries.length}`);
    console.log(`   Total entries to delete: ${allEntriesToDelete.length}`);
    
    if (allEntriesToDelete.length > 0) {
      console.log(`\n🗑️  Entries to delete: ${allEntriesToDelete.join(', ')}`);
      
      // Delete the entries
      const deleteQuery = `
        DELETE FROM t_daily_analysis_cache 
        WHERE id = ANY($1)
        RETURNING id, account_id, analysis_type, created_at, data_size_bytes
      `;
      
      const deleteResult = await pool.query(deleteQuery, [allEntriesToDelete]);
      console.log(`\n✅ Successfully deleted ${deleteResult.rows.length} cache entries:`);
      
      // Group by type for summary
      const deletedByType = {};
      deleteResult.rows.forEach(row => {
        if (!deletedByType[row.analysis_type]) {
          deletedByType[row.analysis_type] = 0;
        }
        deletedByType[row.analysis_type]++;
      });
      
      Object.entries(deletedByType).forEach(([type, count]) => {
        console.log(`   - ${type}: ${count} entries`);
      });
      
      // Show space saved
      const totalSpaceSaved = deleteResult.rows.reduce((sum, row) => sum + (row.data_size_bytes || 0), 0);
      console.log(`\n💾 Space saved: ${Math.round(totalSpaceSaved / 1024)} KB`);
      
    } else {
      console.log('✅ No entries need cleanup!');
    }
    
    // 5. Show final cache stats
    const finalStatsQuery = `
      SELECT 
        analysis_type,
        COUNT(*) as total_entries,
        ROUND(AVG(data_size_bytes)) as avg_size_bytes,
        MAX(created_at) as latest_entry
      FROM t_daily_analysis_cache 
      WHERE analysis_type IN ('generic_url_clustering', 'generic_copy_clustering')
      GROUP BY analysis_type
      ORDER BY analysis_type
    `;
    
    const finalStats = await pool.query(finalStatsQuery);
    console.log(`\n📊 Final cache stats:`);
    finalStats.rows.forEach(row => {
      console.log(`   ${row.analysis_type}: ${row.total_entries} entries, avg ${Math.round(row.avg_size_bytes / 1024)}KB, latest: ${row.latest_entry}`);
    });
    
  } catch (error) {
    console.error('❌ Error during advanced cache cleanup:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// Run the cleanup
advancedCacheCleanup();
