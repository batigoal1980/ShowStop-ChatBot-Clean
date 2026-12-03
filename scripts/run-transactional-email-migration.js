#!/usr/bin/env node
/**
 * Add first_paid_at to users and transactional_email_sent table for dynamic cron emails.
 */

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
    console.log('Running transactional email tracking migration...');
    const sql = fs.readFileSync(path.join(__dirname, 'add-transactional-email-tracking.sql'), 'utf8');
    await pool.query(sql);
    console.log('Done: users.first_paid_at and transactional_email_sent table.');
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

run();
