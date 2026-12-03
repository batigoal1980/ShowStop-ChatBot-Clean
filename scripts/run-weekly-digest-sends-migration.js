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
    const sqlPath = path.join(__dirname, 'migrations', 'add-weekly-digest-sends-log.sql');
    await pool.query(fs.readFileSync(sqlPath, 'utf8'));
    console.log('OK: t_weekly_digest_sends');
    await pool.end();
    process.exit(0);
  } catch (e) {
    console.error(e);
    await pool.end();
    process.exit(1);
  }
}

run();
