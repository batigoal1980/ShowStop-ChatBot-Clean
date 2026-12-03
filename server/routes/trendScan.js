/**
 * /api/trend-scan — Daily trend scan results pushed from the Python pipeline.
 *
 * POST /api/trend-scan/ingest   — Python pipeline pushes results (x-api-key auth)
 * GET  /api/trend-scan/latest   — React page fetches top candidates (session auth)
 * GET  /api/trend-scan/runs     — Last 10 scan summaries (session auth)
 */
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

// ── Auth helpers ──────────────────────────────────────────────────────────────

/** Verify x-api-key for machine-to-machine ingest requests. */
function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'];
  const expected = process.env.TREND_SCAN_API_KEY;
  if (!expected) {
    console.warn('⚠️  TREND_SCAN_API_KEY env var not set — ingest endpoint disabled');
    return res.status(503).json({ error: 'Ingest endpoint not configured' });
  }
  if (!key || key !== expected) {
    return res.status(401).json({ error: 'Invalid or missing x-api-key' });
  }
  next();
}

/** Verify session cookie for browser requests. */
async function requireSession(req, res, next) {
  try {
    let sessionToken = req.cookies?.session_token;
    if (!sessionToken && req.headers.authorization) {
      const h = req.headers.authorization;
      sessionToken = h.startsWith('Bearer ') ? h.substring(7) : h;
    }
    if (!sessionToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const user = await emailAuth.getSessionUser(sessionToken);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    req.user = user;
    next();
  } catch (err) {
    console.error('Session auth error:', err);
    return res.status(401).json({ error: 'Authentication error' });
  }
}

// ── POST /ingest ──────────────────────────────────────────────────────────────

/**
 * Body: { scan_id, run_date, sources, candidates[] }
 * Upserts a scan result row. Each call from the Python pipeline for a given
 * scan_id merges its candidates into any existing row (so CSI + keyword_search
 * can push separately and accumulate in one row).
 */
router.post('/ingest', requireApiKey, async (req, res) => {
  try {
    const { scan_id, run_date, sources, candidates } = req.body;

    if (!scan_id || !run_date || !Array.isArray(candidates)) {
      return res.status(400).json({
        error: 'scan_id, run_date, and candidates[] are required'
      });
    }

    // Merge with existing candidates if a row for this scan_id already exists
    const existing = await pool.query(
      'SELECT candidates, sources FROM t_trend_scan_results WHERE scan_id = $1',
      [scan_id]
    );

    let mergedCandidates = candidates;
    let mergedSources = sources || [];

    if (existing.rows.length > 0) {
      const prev = existing.rows[0];
      const prevCandidates = Array.isArray(prev.candidates) ? prev.candidates : [];
      const prevSources = Array.isArray(prev.sources) ? prev.sources : [];
      // Merge new candidates, deduplicating by trend_name+source (new beats old)
      const seen = new Map();
      for (const c of [...prevCandidates, ...candidates]) {
        const key = `${(c.source||'?')}::${(c.trend_name||'?').toLowerCase().trim()}`;
        seen.set(key, c);  // last write wins — new push overwrites stale entry
      }
      mergedCandidates = [...seen.values()];
      mergedSources = [...new Set([...prevSources, ...(sources || [])])];
    }

    // Keep top 30 per source (so CSI, keyword_search, seed_account etc. all show up)
    const bySource = {};
    for (const c of mergedCandidates) {
      const src = c.source || 'unknown';
      if (!bySource[src]) bySource[src] = [];
      bySource[src].push(c);
    }
    mergedCandidates = [];
    for (const src of Object.keys(bySource)) {
      bySource[src].sort((a, b) => (b.rank_score || 0) - (a.rank_score || 0));
      mergedCandidates.push(...bySource[src].slice(0, 30));
    }
    // Final sort by rank_score for display ordering
    mergedCandidates.sort((a, b) => (b.rank_score || 0) - (a.rank_score || 0));

    // Re-number ranks
    mergedCandidates.forEach((c, i) => { c.rank = i + 1; });

    const upsertSql = `
      INSERT INTO t_trend_scan_results (scan_id, run_date, sources, total_candidates, candidates)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (scan_id) DO UPDATE SET
        run_date         = EXCLUDED.run_date,
        sources          = EXCLUDED.sources,
        total_candidates = EXCLUDED.total_candidates,
        candidates       = EXCLUDED.candidates
      RETURNING scan_id, total_candidates
    `;

    const result = await pool.query(upsertSql, [
      scan_id,
      new Date(run_date),
      JSON.stringify(mergedSources),
      mergedCandidates.length,
      JSON.stringify(mergedCandidates)
    ]);

    console.log(`✅ Trend scan ingested: scan_id=${scan_id}, candidates=${mergedCandidates.length}`);

    res.json({
      success: true,
      scan_id: result.rows[0].scan_id,
      total_candidates: result.rows[0].total_candidates
    });
  } catch (err) {
    console.error('❌ /trend-scan/ingest error:', err);
    res.status(500).json({ error: 'Failed to ingest scan results', details: err.message });
  }
});

// ── GET /latest ───────────────────────────────────────────────────────────────

/**
 * Returns the most recent scan row: { scan_id, run_date, sources, candidates[] }
 */
router.get('/latest', requireSession, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT scan_id, run_date, sources, total_candidates, candidates
      FROM t_trend_scan_results
      ORDER BY run_date DESC, total_candidates DESC
      LIMIT 1
    `);

    if (result.rows.length === 0) {
      return res.json({ scan_id: null, run_date: null, sources: [], candidates: [] });
    }

    const row = result.rows[0];
    res.json({
      scan_id: row.scan_id,
      run_date: row.run_date,
      sources: row.sources || [],
      total_candidates: row.total_candidates,
      candidates: row.candidates || []
    });
  } catch (err) {
    console.error('❌ /trend-scan/latest error:', err);
    res.status(500).json({ error: 'Failed to fetch latest scan', details: err.message });
  }
});

// ── GET /runs ─────────────────────────────────────────────────────────────────

/**
 * Returns last 10 scan summaries (no full candidates array).
 */
router.get('/runs', requireSession, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT scan_id, run_date, sources, total_candidates, created_at
      FROM t_trend_scan_results
      ORDER BY run_date DESC
      LIMIT 10
    `);

    res.json({ runs: result.rows });
  } catch (err) {
    console.error('❌ /trend-scan/runs error:', err);
    res.status(500).json({ error: 'Failed to fetch scan runs', details: err.message });
  }
});

// ── GET /oembed ────────────────────────────────────────────────────────────────

/**
 * Server-side proxy for TikTok oEmbed API to avoid browser CORS restrictions.
 * GET /api/trend-scan/oembed?url=<tiktok_video_url>
 * Returns { thumbnail_url, author_name, title } or 404.
 */
router.get('/oembed', requireSession, async (req, res) => {
  const { url } = req.query;
  if (!url || !url.includes('tiktok.com')) {
    return res.status(400).json({ error: 'Invalid or missing TikTok URL' });
  }
  try {
    const https = require('https');
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    const data = await new Promise((resolve, reject) => {
      https.get(oembedUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => {
        let body = '';
        r.on('data', chunk => body += chunk);
        r.on('end', () => {
          try { resolve(JSON.parse(body)); } catch { resolve(null); }
        });
      }).on('error', reject);
    });
    if (!data || !data.thumbnail_url) return res.status(404).json({ error: 'No thumbnail' });
    res.json({ thumbnail_url: data.thumbnail_url, author_name: data.author_name, title: data.title });
  } catch (err) {
    res.status(500).json({ error: 'oEmbed fetch failed', details: err.message });
  }
});

module.exports = router;
