#!/usr/bin/env node
/**
 * Clear existing pattern taxonomy to allow regeneration
 */

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const ACCOUNT_ID = process.env.ACCOUNT_ID || 'act_1000000000000001';

async function clearTaxonomy() {
  try {
    console.log(`🧹 Clearing pattern taxonomy for account: ${ACCOUNT_ID}`);
    
    // Delete taxonomy
    const deleteTaxonomy = await pool.query(
      'DELETE FROM t_pattern_taxonomy WHERE account_id = $1',
      [ACCOUNT_ID]
    );
    console.log(`✅ Deleted taxonomy: ${deleteTaxonomy.rowCount} row(s)`);
    
    // Optionally clear derived patterns from assets (uncomment if you want to regenerate all)
    const clearPatterns = await pool.query(
      `UPDATE t_asset_analysis 
       SET hook_pattern = NULL, messaging_pattern = NULL, concept_pattern = NULL, updated_at = NOW()
       WHERE account_id = $1`,
      [ACCOUNT_ID]
    );
    console.log(`✅ Cleared derived patterns from ${clearPatterns.rowCount} assets`);
    
    console.log('\n✨ Taxonomy cleared! You can now run generate-derived-patterns-clustered.js to regenerate.');
    
  } catch (error) {
    console.error('❌ Error clearing taxonomy:', error.message);
    throw error;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  clearTaxonomy()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { clearTaxonomy };




