/**
 * /api/trend-video-social — Auto-generated social video clips for approved trends.
 *
 * GET  /pending        — Python poller fetches approved trends with no video yet (x-api-key)
 * POST /push           — Python poller pushes generated video + caption (x-api-key + multipart)
 * GET  /               — Admin lists all generated videos (session + admin)
 * GET  /video/:id      — Admin streams video binary (session + admin)
 * DELETE /:id          — Admin deletes a video entry (session + admin)
 */
const express = require('express');
const router  = express.Router();
const multer  = require('multer');
const { Pool } = require('pg');
const EmailAuthService = require('../services/emailAuth');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const emailAuth = new EmailAuthService();
const upload    = multer({ storage: multer.memoryStorage() });

// ── Auth helpers ──────────────────────────────────────────────────────────────

function requireApiKey(req, res, next) {
  const key      = req.headers['x-api-key'];
  const expected = process.env.TREND_SCAN_API_KEY;
  if (!expected) {
    return res.status(503).json({ error: 'TREND_SCAN_API_KEY not configured' });
  }
  if (!key || key !== expected) {
    return res.status(401).json({ error: 'Invalid or missing x-api-key' });
  }
  next();
}

async function requireAdmin(req, res, next) {
  try {
    let sessionToken = req.cookies?.session_token;
    if (!sessionToken && req.headers.authorization) {
      const h = req.headers.authorization;
      sessionToken = h.startsWith('Bearer ') ? h.substring(7) : h;
    }
    if (!sessionToken) return res.status(401).json({ error: 'Authentication required' });
    const user = await emailAuth.getSessionUser(sessionToken);
    if (!user) return res.status(401).json({ error: 'Invalid or expired session' });
    if (!user.isAdmin) return res.status(403).json({ error: 'Admin access required' });
    req.user = user;
    next();
  } catch (err) {
    console.error('Admin auth error:', err);
    return res.status(401).json({ error: 'Authentication error' });
  }
}

// ── GET /pending ──────────────────────────────────────────────────────────────

router.get('/pending', requireApiKey, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        t.id, t.trend_name, t.source_urls, t.hook, t.template,
        t.optimization_cues, t.how_to_use, t.trend_elements,
        t.difficulty_to_create, t.trend_type, t.trend_anchor
      FROM t_trend_spotter_templates t
      WHERE t.status = 'approved'
        AND NOT EXISTS (
          SELECT 1 FROM t_trend_social_videos v WHERE v.trend_id = t.id
        )
      ORDER BY t.created_at DESC
    `);
    res.json({ success: true, trends: result.rows });
  } catch (err) {
    console.error('❌ /trend-video-social/pending error:', err);
    res.status(500).json({ error: 'Failed to fetch pending trends' });
  }
});

// ── POST /push ────────────────────────────────────────────────────────────────

router.post('/push', requireApiKey, upload.single('video'), async (req, res) => {
  try {
    const { trend_id, caption } = req.body;
    const file = req.file;

    if (!trend_id || !file) {
      return res.status(400).json({ error: 'trend_id and video file are required' });
    }

    // Fetch trend_name from DB (don't trust client)
    const trendRow = await pool.query(
      'SELECT trend_name FROM t_trend_spotter_templates WHERE id = $1',
      [parseInt(trend_id, 10)]
    );
    const trend_name = trendRow.rows[0]?.trend_name || '';

    await pool.query(
      `INSERT INTO t_trend_social_videos (trend_id, trend_name, caption, video_data, status)
       VALUES ($1, $2, $3, $4, 'ready')`,
      [parseInt(trend_id, 10), trend_name, caption || '', file.buffer]
    );

    console.log(`✅ Trend video pushed: trend_id=${trend_id} (${trend_name})`);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ /trend-video-social/push error:', err);
    res.status(500).json({ error: 'Failed to save trend video' });
  }
});

// ── GET / ─────────────────────────────────────────────────────────────────────

router.get('/', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, trend_id, trend_name, caption, status, created_at,
             octet_length(video_data) AS video_bytes
      FROM t_trend_social_videos
      ORDER BY created_at DESC
    `);
    res.json({ success: true, videos: result.rows });
  } catch (err) {
    console.error('❌ /trend-video-social list error:', err);
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
});

// ── GET /video/:id ────────────────────────────────────────────────────────────

router.get('/video/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT video_data FROM t_trend_social_videos WHERE id = $1',
      [parseInt(id, 10)]
    );
    if (!result.rows[0]?.video_data) {
      return res.status(404).json({ error: 'Video not found' });
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(result.rows[0].video_data);
  } catch (err) {
    console.error('❌ /trend-video-social/video/:id error:', err);
    res.status(500).json({ error: 'Failed to stream video' });
  }
});

// ── DELETE /:id ───────────────────────────────────────────────────────────────

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM t_trend_social_videos WHERE id = $1', [parseInt(id, 10)]);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ /trend-video-social delete error:', err);
    res.status(500).json({ error: 'Failed to delete video' });
  }
});

module.exports = router;
