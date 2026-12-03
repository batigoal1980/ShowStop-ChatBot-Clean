/**
 * Public API for weekly digest subscribe/unsubscribe (no auth required).
 * Uses JWT token from email link to identify the user.
 */
const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const { verifyToken } = require('../services/digestPreferences');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

/**
 * POST /api/digest-preferences
 * Body: { token, action: 'subscribe' | 'unsubscribe' }
 * Returns: { success, subscribed, email? }
 */
router.post('/', async (req, res) => {
  try {
    const { token, action } = req.body;
    const payload = verifyToken(token);
    if (!payload) {
      return res.status(400).json({ success: false, error: 'Invalid or expired link. Use the link from your latest digest email.' });
    }
    if (action !== 'subscribe' && action !== 'unsubscribe') {
      return res.status(400).json({ success: false, error: 'Action must be subscribe or unsubscribe.' });
    }
    const subscribed = action === 'subscribe';
    const result = await pool.query(
      'UPDATE users SET weekly_digest_subscribed = $1 WHERE id = $2 RETURNING id, email',
      [subscribed, payload.userId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const email = result.rows[0].email;
    return res.json({ success: true, subscribed, email });
  } catch (err) {
    console.error('digest-preferences POST:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

/**
 * GET /api/digest-preferences/status?token=...
 * Returns: { subscribed, email } for the preferences page.
 */
router.get('/status', async (req, res) => {
  try {
    const token = req.query.token;
    const payload = verifyToken(token);
    if (!payload) {
      return res.status(400).json({ success: false, error: 'Invalid or expired link.' });
    }
    const result = await pool.query(
      'SELECT email, COALESCE(weekly_digest_subscribed, false) AS subscribed FROM users WHERE id = $1',
      [payload.userId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const row = result.rows[0];
    return res.json({ success: true, subscribed: row.subscribed, email: row.email });
  } catch (err) {
    console.error('digest-preferences status:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

module.exports = router;
