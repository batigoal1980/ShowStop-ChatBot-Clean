#!/usr/bin/env node
/**
 * Setup script to add derived pattern columns to t_asset_analysis table
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function setupDerivedPatterns() {
  try {
    console.log('📝 Setting up derived pattern columns...');
    
    // Read SQL files
    const sqlPath1 = path.join(__dirname, 'add-derived-patterns-to-asset-analysis.sql');
    const sql1 = fs.readFileSync(sqlPath1, 'utf8');
    
    const sqlPath2 = path.join(__dirname, 'create-pattern-taxonomy-table.sql');
    const sql2 = fs.readFileSync(sqlPath2, 'utf8');
    
    // Execute SQL
    await pool.query(sql1);
    console.log('✅ Successfully added derived pattern columns to t_asset_analysis table');
    console.log('   - hook_pattern');
    console.log('   - messaging_pattern');
    console.log('   - concept_pattern');
    console.log('   - Indexes created');
    
    await pool.query(sql2);
    console.log('✅ Successfully created t_pattern_taxonomy table');
    console.log('   - Stores common taxonomy per account');
    console.log('   - Ensures all ads share the same pattern labels');
    
  } catch (error) {
    console.error('❌ Error setting up derived patterns:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  setupDerivedPatterns()
    .then(() => {
      console.log('\n🎉 Setup completed successfully!');
      console.log('💡 Next step: Run "node scripts/generate-derived-patterns-clustered.js" to generate patterns');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Setup failed:', error);
      process.exit(1);
    });
}

module.exports = { setupDerivedPatterns };

