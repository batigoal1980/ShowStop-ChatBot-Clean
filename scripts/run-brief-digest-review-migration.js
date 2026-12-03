const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

async function run() {
  try {
    const sqlPath = path.join(__dirname, 'migrations', 'add-brief-digest-review-crm-login.sql');
    await pool.query(fs.readFileSync(sqlPath, 'utf8'));
    console.log('OK: brief digest items, eval table, users.login_count');
    await pool.end();
    process.exit(0);
  } catch (e) {
    console.error(e);
    await pool.end();
    process.exit(1);
  }
}

run();
