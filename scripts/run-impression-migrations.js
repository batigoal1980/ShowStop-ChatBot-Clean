#!/usr/bin/env node
/**
 * Run migrations for video_impression_snapshots and brands / brand_impression_daily.
 * Usage: node scripts/run-impression-migrations.js
 */

require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});

const migrationFiles = [
  'add-video-impression-snapshots-and-brands.sql',
  'add-trend-momentum-and-brand-video-daily.sql',
  'add-video-baseline-impressions.sql'
];

async function run() {
  for (const file of migrationFiles) {
    const migrationPath = path.join(__dirname, 'migrations', file);
    const sql = fs.readFileSync(migrationPath, 'utf8');
    const statements = sql
      .split(';')
      .map((s) => s.replace(/--[^\n]*/g, '').trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await pool.query(stmt + ';');
    }
    console.log('Applied:', file);
  }
  console.log('Migrations applied: video_impression_snapshots, brands, brand_impression_daily, trend_momentum_daily, brand_video_daily');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => pool.end());
