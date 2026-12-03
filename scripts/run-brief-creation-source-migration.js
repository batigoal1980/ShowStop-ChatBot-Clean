#!/usr/bin/env node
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
    const sql = fs.readFileSync(path.join(__dirname, 'add-brief-creation-source.sql'), 'utf8');
    await pool.query(sql);
    console.log('OK: t_content_board_briefs.creation_source added.');
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

run();
