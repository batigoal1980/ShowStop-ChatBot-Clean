const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const EmailAuthService = require('../services/emailAuth');
const { fetchTiktokProfileVideos } = require('../../scripts/tiktok-profile-fetch');
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined
});
const emailAuth = new EmailAuthService();

async function getUserId(req) {
  let sessionToken = req.cookies?.session_token;
  if (!sessionToken && req.headers.authorization) {
    const authHeader = req.headers.authorization;
    sessionToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
  }
  if (!sessionToken) return null;
  const user = await emailAuth.getSessionUser(sessionToken);
  return user?.email || null;
}

/**
 * GET /api/social-profile?handle=...&platform=tiktok
 * Fetch latest 10 videos for a social handle (TikTok first) with engagement data,
 * sorted by impression. Returns { success, handle, platform, videos, totalImpression }.
 */
router.get('/', async (req, res) => {
  try {
    const handle = (req.query.handle || '').trim();
    const platform = (req.query.platform || 'tiktok').toLowerCase();

    if (!handle) {
      return res.status(400).json({
        success: false,
        error: 'Missing handle'
      });
    }

    if (platform !== 'tiktok') {
      return res.status(400).json({
        success: false,
        error: 'Only TikTok is supported for now'
      });
    }

    const { videos, totalImpression } = await fetchTiktokProfileVideos(handle);

    res.json({
      success: true,
      handle: handle.replace(/^@/, ''),
      platform: 'tiktok',
      videos,
      totalImpression
    });
  } catch (err) {
    console.error('social-profile fetch error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to fetch profile videos'
    });
  }
});

/**
 * POST /api/social-profile/match
 * Body: { videos: Array<{ rank, desc, url, postedAt, impression, likes, comments, shares, hashtags? }> }
 * Uses LLM to match each video to the best trend (by trend_name). Requires auth.
 * Returns { success, matches: Array<{ videoRank, trendId, trendName }> }.
 */
router.post('/match', async (req, res) => {
  try {
    const userId = await getUserId(req);
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }
    const videos = req.body?.videos;
    if (!Array.isArray(videos) || videos.length === 0) {
      return res.status(400).json({ success: false, error: 'Body must include videos array' });
    }

    const trendsResult = await pool.query(
      `SELECT id, trend_name, sound_tt,
       COALESCE(template->>'sound', hook->>'sound', '') AS template_sound
       FROM t_trend_spotter_templates
       WHERE user_id = $1 OR status = 'approved'
       ORDER BY trend_name`,
      [userId]
    );
    const trends = trendsResult.rows;
    if (trends.length === 0) {
      return res.json({ success: true, matches: videos.map((v) => ({ videoRank: v.rank, trendId: null, trendName: null, matchScore: 0 })) });
    }

    const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });

    const videosText = videos.map((v) => {
      const meta = [
        `Rank: ${v.rank}`,
        `Caption: ${(v.desc || '').slice(0, 500)}`,
        `Hashtags: ${Array.isArray(v.hashtags) ? v.hashtags.join(', ') : ''}`,
        `Music: ${[v.musicName, v.musicAuthor].filter(Boolean).join(' - ') || '—'}`,
        `Posted: ${v.postedAt || '—'}`,
        `Impressions: ${v.impression ?? '—'}, Likes: ${v.likes ?? '—'}, Comments: ${v.comments ?? '—'}, Shares: ${v.shares ?? '—'}`
      ].join('\n');
      return `--- Video ${v.rank} ---\n${meta}`;
    }).join('\n\n');

    const trendsText = trends.map((t) => {
      const sound = [t.sound_tt, t.template_sound].filter(Boolean).join('; ').trim() || '—';
      return `- id: ${t.id}, name: "${t.trend_name}", sound/music: ${sound}`;
    }).join('\n');

    const prompt = `You are matching TikTok videos to trend templates.

TREND TEMPLATES (choose only from this list). Use id and name; sound/music can help when themes are similar:
${trendsText}

VIDEOS:
${videosText}

TASK: For each video (by Rank), always pick the SINGLE best-matching trend from the list above (theme, topic, intent, music/sound). Even a weak match is useful: assign the closest trend and use matchScore to indicate confidence. Only use trendId/trendName null if there are zero trends in the list. matchScore: 0.3 = weak/some overlap, 0.5 = moderate, 0.8+ = strong fit, 1 = perfect fit.

Return a JSON array only, no markdown or explanation. Each element must have: videoRank (number), trendId (number or null), trendName (string or null), matchScore (number from 0 to 1).
Example: [{"videoRank":1,"trendId":5,"trendName":"Valentine Pickleball","matchScore":0.92},{"videoRank":2,"trendId":3,"trendName":"Other Trend","matchScore":0.35}]
`;

    const result = await model.generateContent(prompt);
    const text = (result.response && result.response.text()) || '';
    let matches = [];
    try {
      const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleaned);
      matches = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (jsonMatch) matches = JSON.parse(jsonMatch[0]);
    }
    const idToName = new Map(trends.map((t) => [t.id, t.trend_name]));
    matches = videos.map((v) => {
      const m = matches.find((x) => x.videoRank === v.rank) || {};
      const trendId = m.trendId != null ? Number(m.trendId) : null;
      const trendName = trendId != null ? (idToName.get(trendId) || m.trendName) : null;
      let matchScore = typeof m.matchScore === 'number' ? m.matchScore : (trendId != null ? 0.5 : 0);
      matchScore = Math.max(0, Math.min(1, matchScore));
      return { videoRank: v.rank, trendId, trendName, matchScore };
    });

    res.json({ success: true, matches });
  } catch (err) {
    console.error('social-profile match error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Match failed'
    });
  }
});

module.exports = router;
