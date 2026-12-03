/**
 * Signed tokens + helpers for Weekly Trend Digest open tracking (1×1 pixel).
 */
const jwt = require('jsonwebtoken');

const PURPOSE_WEEKLY_DIGEST = 'weekly_digest_open';
const SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET;
const TOKEN_EXPIRY_SEC = 90 * 24 * 60 * 60; // 90 days after send

/**
 * @param {string|number} userId
 * @param {string} periodStartIso - digest.period_start (ISO string)
 * @param {string} periodEndIso - digest.period_end
 */
function createWeeklyDigestOpenToken(userId, periodStartIso, periodEndIso) {
  const ps = String(periodStartIso || '').slice(0, 10);
  const pe = String(periodEndIso || '').slice(0, 10);
  const exp = Math.floor(Date.now() / 1000) + TOKEN_EXPIRY_SEC;
  return jwt.sign(
    {
      purpose: PURPOSE_WEEKLY_DIGEST,
      userId: String(userId),
      ps,
      pe,
      exp
    },
    SECRET
  );
}

function verifyWeeklyDigestOpenToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token.trim(), SECRET);
    if (decoded.purpose !== PURPOSE_WEEKLY_DIGEST || !decoded.userId || !decoded.ps || !decoded.pe) {
      return null;
    }
    return {
      userId: String(decoded.userId),
      periodStart: decoded.ps,
      periodEnd: decoded.pe
    };
  } catch {
    return null;
  }
}

/** Absolute URL for the tracking pixel (pass app base URL, no trailing slash). */
function weeklyDigestOpenPixelUrl(appUrl, token) {
  const base = String(appUrl || '').replace(/\/$/, '');
  return `${base}/api/email/open.gif?t=${encodeURIComponent(token)}`;
}

module.exports = {
  createWeeklyDigestOpenToken,
  verifyWeeklyDigestOpenToken,
  weeklyDigestOpenPixelUrl
};
