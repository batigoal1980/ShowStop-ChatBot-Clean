/**
 * Public API for Friday brief digest: feedback (token) and subscribe/unsubscribe.
 */
const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const {
  verifyBriefDigestFeedbackToken,
  verifyBriefDigestUnsubToken
} = require('../services/briefDigestTokens');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

/**
 * POST /api/brief-digest/feedback
 * Body: { token, rating?: number, feedbackText?: string }
 */
router.post('/feedback', async (req, res) => {
  try {
    const { token, rating, feedbackText } = req.body || {};
    const payload = verifyBriefDigestFeedbackToken(token);
    if (!payload) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or expired link. Open the link from your latest Friday brief email.'
      });
    }

    let r =
      rating !== undefined && rating !== null && rating !== ''
        ? parseInt(String(rating), 10)
        : null;
    if (r !== null && (Number.isNaN(r) || r < 1 || r > 5)) {
      return res.status(400).json({ success: false, error: 'Rating must be between 1 and 5.' });
    }
    if (Number.isNaN(r)) r = null;

    const text = typeof feedbackText === 'string' ? feedbackText.trim() : '';
    const textOrNull = text.length ? text : null;

    if (r === null && !textOrNull) {
      return res.status(400).json({
        success: false,
        error: 'Please choose a star rating and/or enter feedback.'
      });
    }

    await pool.query(
      `INSERT INTO t_brief_digest_feedback (user_id, week_key, trend_id, slot_index, rating, feedback_text)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, week_key, slot_index)
       DO UPDATE SET
         trend_id = EXCLUDED.trend_id,
         rating = COALESCE(EXCLUDED.rating, t_brief_digest_feedback.rating),
         feedback_text = COALESCE(EXCLUDED.feedback_text, t_brief_digest_feedback.feedback_text),
         updated_at = NOW()`,
      [payload.userId, payload.weekKey, payload.trendId, payload.slot, r, textOrNull]
    );

    console.log(
      `[brief-digest] feedback saved user=${payload.userId} week=${payload.weekKey} slot=${payload.slot} trend=${payload.trendId} rating=${r}`
    );

    return res.json({ success: true });
  } catch (err) {
    if (err && err.code === '42P01') {
      return res.status(503).json({
        success: false,
        error: 'Feedback storage is not set up yet. Run the weekly brief digest migration.'
      });
    }
    console.error('brief-digest feedback POST:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

/**
 * GET /api/brief-digest/feedback/status?token=
 */
router.get('/feedback/status', async (req, res) => {
  try {
    const token = req.query.token;
    const payload = verifyBriefDigestFeedbackToken(token);
    if (!payload) {
      return res.status(400).json({ success: false, error: 'Invalid or expired link.' });
    }
    const trendR = await pool.query(
      'SELECT trend_name FROM t_trend_spotter_templates WHERE id = $1',
      [payload.trendId]
    );
    const fbR = await pool.query(
      `SELECT rating, feedback_text FROM t_brief_digest_feedback
       WHERE user_id = $1 AND week_key = $2 AND slot_index = $3`,
      [payload.userId, payload.weekKey, payload.slot]
    );
    const row = fbR.rows[0];
    return res.json({
      success: true,
      trendName: trendR.rows[0]?.trend_name || null,
      rating: row?.rating ?? null,
      feedbackText: row?.feedback_text || ''
    });
  } catch (err) {
    console.error('brief-digest feedback status:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

/**
 * POST /api/brief-digest/preferences
 * Body: { token, action: 'subscribe' | 'unsubscribe' }
 */
router.post('/preferences', async (req, res) => {
  try {
    const { token, action } = req.body || {};
    const payload = verifyBriefDigestUnsubToken(token);
    if (!payload) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or expired link. Use the link from your Friday brief email.'
      });
    }
    if (action !== 'subscribe' && action !== 'unsubscribe') {
      return res.status(400).json({ success: false, error: 'Action must be subscribe or unsubscribe.' });
    }
    const subscribed = action === 'subscribe';
    const result = await pool.query(
      'UPDATE users SET weekly_brief_digest_subscribed = $1 WHERE id = $2 RETURNING id, email',
      [subscribed, payload.userId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    return res.json({ success: true, subscribed, email: result.rows[0].email });
  } catch (err) {
    if (err && err.code === '42703') {
      return res.status(503).json({
        success: false,
        error: 'Preferences column missing. Run the weekly brief digest migration.'
      });
    }
    console.error('brief-digest preferences POST:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

/**
 * GET /api/brief-digest/preferences/status?token=
 */
router.get('/preferences/status', async (req, res) => {
  try {
    const token = req.query.token;
    const payload = verifyBriefDigestUnsubToken(token);
    if (!payload) {
      return res.status(400).json({ success: false, error: 'Invalid or expired link.' });
    }
    const result = await pool.query(
      `SELECT email, COALESCE(weekly_brief_digest_subscribed, true) AS subscribed FROM users WHERE id = $1`,
      [payload.userId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const row = result.rows[0];
    return res.json({ success: true, subscribed: row.subscribed, email: row.email });
  } catch (err) {
    console.error('brief-digest preferences status:', err);
    return res.status(500).json({ success: false, error: 'Something went wrong.' });
  }
});

module.exports = router;
