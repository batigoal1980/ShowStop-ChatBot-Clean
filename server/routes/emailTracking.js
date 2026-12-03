/**
 * GET /api/email/open.gif?t=<jwt> — record Weekly Trend Digest open, return 1×1 transparent GIF.
 * No auth; token is signed. Safe to cache-bust via unique URL per recipient+period.
 */
const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const { verifyWeeklyDigestOpenToken } = require('../services/emailOpenTracking');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

/** 1×1 transparent GIF */
const PIXEL_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

router.get('/open.gif', async (req, res) => {
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  const token = req.query.t;
  const payload = typeof token === 'string' ? verifyWeeklyDigestOpenToken(token) : null;
  if (!payload) {
    return res.status(200).send(PIXEL_GIF);
  }

  try {
    await pool.query(
      `INSERT INTO t_weekly_digest_email_opens (user_id, period_start, period_end, first_opened_at, last_opened_at, open_count)
       VALUES ($1, $2::date, $3::date, NOW(), NOW(), 1)
       ON CONFLICT (user_id, period_start, period_end)
       DO UPDATE SET
         open_count = t_weekly_digest_email_opens.open_count + EXCLUDED.open_count,
         last_opened_at = NOW()`,
      [payload.userId, payload.periodStart, payload.periodEnd]
    );
  } catch (err) {
    if (err && err.code === '42P01') {
      console.warn('[email/open.gif] t_weekly_digest_email_opens missing — run migration add-weekly-digest-email-opens.sql');
    } else {
      console.warn('[email/open.gif] DB:', err.message);
    }
  }

  return res.status(200).send(PIXEL_GIF);
});

module.exports = router;
