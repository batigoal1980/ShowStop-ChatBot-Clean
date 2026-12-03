/**
 * Run migration: create t_trend_spotter_video_covers table.
 * Usage: node scripts/run-add-video-covers-migration.js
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
  const sqlPath = path.join(__dirname, 'migrations', 'add-trend-spotter-video-covers.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
  const s3Path = path.join(__dirname, 'migrations', 'add-video-covers-s3-url.sql');
  const s3Sql = fs.readFileSync(s3Path, 'utf8');
  await pool.query(s3Sql);
  console.log('✅ Migration completed: t_trend_spotter_video_covers table and cover_s3_url column.');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
