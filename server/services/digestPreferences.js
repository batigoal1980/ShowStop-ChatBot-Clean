/**
 * JWT tokens for digest subscribe/unsubscribe links (no login required).
 * Used in weekly digest email and /digest-preferences page.
 */
const jwt = require('jsonwebtoken');

const PURPOSE = 'digest_preferences';
const EXPIRY_DAYS = 365;
const SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET;

function createToken(userId) {
  const exp = Math.floor(Date.now() / 1000) + EXPIRY_DAYS * 24 * 60 * 60;
  return jwt.sign(
    { userId: String(userId), purpose: PURPOSE, exp },
    SECRET
  );
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token.trim(), SECRET);
    if (decoded.purpose !== PURPOSE || !decoded.userId) return null;
    return { userId: decoded.userId };
  } catch {
    return null;
  }
}

module.exports = {
  createToken,
  verifyToken
};
