/**
 * JWTs for Friday brief digest: per-brief feedback links and unsubscribe (no login).
 */
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET;
const FEEDBACK_EXPIRY_DAYS = 90;
const UNSUB_EXPIRY_DAYS = 365;

const PURPOSE_FEEDBACK = 'brief_digest_feedback';
const PURPOSE_UNSUB = 'brief_digest_unsub';

function createBriefDigestFeedbackToken({ userId, weekKey, slot, trendId }) {
  const exp = Math.floor(Date.now() / 1000) + FEEDBACK_EXPIRY_DAYS * 24 * 60 * 60;
  return jwt.sign(
    {
      purpose: PURPOSE_FEEDBACK,
      userId: String(userId),
      weekKey: String(weekKey),
      slot: Number(slot),
      trendId: Number(trendId),
      exp
    },
    SECRET
  );
}

function verifyBriefDigestFeedbackToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token.trim(), SECRET);
    if (decoded.purpose !== PURPOSE_FEEDBACK) return null;
    if (!decoded.userId || decoded.weekKey == null || decoded.slot == null || decoded.trendId == null) return null;
    return {
      userId: String(decoded.userId),
      weekKey: String(decoded.weekKey),
      slot: Number(decoded.slot),
      trendId: Number(decoded.trendId)
    };
  } catch {
    return null;
  }
}

function createBriefDigestUnsubToken(userId) {
  const exp = Math.floor(Date.now() / 1000) + UNSUB_EXPIRY_DAYS * 24 * 60 * 60;
  return jwt.sign({ purpose: PURPOSE_UNSUB, userId: String(userId), exp }, SECRET);
}

function verifyBriefDigestUnsubToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token.trim(), SECRET);
    if (decoded.purpose !== PURPOSE_UNSUB || !decoded.userId) return null;
    return { userId: String(decoded.userId) };
  } catch {
    return null;
  }
}

module.exports = {
  createBriefDigestFeedbackToken,
  verifyBriefDigestFeedbackToken,
  createBriefDigestUnsubToken,
  verifyBriefDigestUnsubToken
};
