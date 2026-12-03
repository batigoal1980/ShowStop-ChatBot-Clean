/**
 * Run migration: add template JSONB to t_content_board_briefs.
 * Usage: node scripts/run-add-brief-template-migration.js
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
  const sqlPath = path.join(__dirname, 'migrations', 'add-brief-template-column.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
  console.log('✅ Migration completed: template column added to t_content_board_briefs.');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
