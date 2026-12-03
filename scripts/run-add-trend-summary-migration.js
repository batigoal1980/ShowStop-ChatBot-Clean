/**
 * Run migration: add trend_summary, trend_elements, how_to_use to t_trend_spotter_templates.
 * Usage: node scripts/run-add-trend-summary-migration.js
 */
require('dotenv').config();
const { Pool } = require('pg');
const path = require('path');
const fs = require('fs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
});

async function run() {
  const sqlPath = path.join(__dirname, 'migrations', 'add-trend-summary-elements-how-to-use.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
  console.log('✅ Migration completed: trend_summary, trend_elements, how_to_use added to t_trend_spotter_templates.');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
