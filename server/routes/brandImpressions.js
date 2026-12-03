const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const EmailAuthService = require('../services/emailAuth');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const emailAuth = new EmailAuthService();

async function isAdminUser(req) {
  try {
    let sessionToken = req.cookies?.session_token;
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      sessionToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
    }
    if (!sessionToken) return false;
    const user = await emailAuth.getSessionUser(sessionToken);
    return user && user.isAdmin === true;
  } catch (e) {
    return false;
  }
}

/**
 * GET /api/brand-impressions/brands
 * List all brands (admin only)
 */
router.get('/brands', async (req, res) => {
  try {
    if (!(await isAdminUser(req))) {
      return res.status(403).json({ success: false, error: 'Admin only' });
    }
    const result = await pool.query(
      'SELECT id, name, tiktok_handle, instagram_handle, created_at FROM brands ORDER BY name'
    );
    res.json({ success: true, brands: result.rows });
  } catch (err) {
    console.error('Error listing brands:', err);
    res.status(500).json({ success: false, error: 'Failed to list brands' });
  }
});

/**
 * GET /api/brand-impressions/top-videos?brandId=1
 * Latest day's top 10 videos and daily totals for chart (admin only)
 */
router.get('/top-videos', async (req, res) => {
  try {
    if (!(await isAdminUser(req))) {
      return res.status(403).json({ success: false, error: 'Admin only' });
    }
    const brandId = req.query.brandId;
    if (!brandId) {
      return res.status(400).json({ success: false, error: 'brandId required' });
    }
    const latest = await pool.query(`
      SELECT snapshot_date FROM brand_video_daily
      WHERE brand_id = $1
      ORDER BY snapshot_date DESC
      LIMIT 1
    `, [brandId]);
    if (latest.rows.length === 0) {
      return res.json({ success: true, latestTop10: [], dailyTotals: [] });
    }
    const latestDate = latest.rows[0].snapshot_date;
    const top10 = await pool.query(`
      SELECT position, video_identifier, play_count, likes
      FROM brand_video_daily
      WHERE brand_id = $1 AND snapshot_date = $2
      ORDER BY position ASC
    `, [brandId, latestDate]);
    const dailyTotals = await pool.query(`
      SELECT snapshot_date AS date, SUM(play_count) AS total_views
      FROM brand_video_daily
      WHERE brand_id = $1
      GROUP BY snapshot_date
      ORDER BY snapshot_date ASC
    `, [brandId]);
    res.json({
      success: true,
      latestTop10: top10.rows.map((r) => ({
        position: r.position,
        videoIdentifier: r.video_identifier,
        playCount: parseInt(r.play_count, 10) || 0,
        likes: parseInt(r.likes, 10) || 0
      })),
      dailyTotals: dailyTotals.rows.map((r) => ({
        date: r.date,
        totalViews: parseInt(r.total_views, 10) || 0
      }))
    });
  } catch (err) {
    console.error('Error fetching brand top videos:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch top videos' });
  }
});

/**
 * GET /api/brand-impressions/daily?brandId=1
 * Daily impression totals per platform for a brand (admin only)
 */
router.get('/daily', async (req, res) => {
  try {
    if (!(await isAdminUser(req))) {
      return res.status(403).json({ success: false, error: 'Admin only' });
    }
    const brandId = req.query.brandId;
    if (!brandId) {
      return res.status(400).json({ success: false, error: 'brandId required' });
    }
    const result = await pool.query(
      `SELECT platform, snapshot_date AS date, total_views AS views, total_likes AS likes, video_count
       FROM brand_impression_daily
       WHERE brand_id = $1
       ORDER BY snapshot_date ASC`,
      [brandId]
    );
    const byDate = {};
    result.rows.forEach((r) => {
      const d = r.date;
      if (!byDate[d]) byDate[d] = { date: d, tiktok: 0, instagram: 0, tiktokLikes: 0, instagramLikes: 0 };
      if (r.platform === 'tiktok') {
        byDate[d].tiktok = Number(r.views) || 0;
        byDate[d].tiktokLikes = Number(r.likes) || 0;
      } else if (r.platform === 'instagram') {
        byDate[d].instagram = Number(r.views) || 0;
        byDate[d].instagramLikes = Number(r.likes) || 0;
      }
    });
    const dates = Object.keys(byDate).sort();
    const series = dates.map((d) => ({
      date: d,
      ...byDate[d],
      total: (byDate[d].tiktok || 0) + (byDate[d].instagram || 0)
    }));
    res.json({ success: true, series });
  } catch (err) {
    console.error('Error fetching brand daily:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch daily data' });
  }
});

module.exports = router;
