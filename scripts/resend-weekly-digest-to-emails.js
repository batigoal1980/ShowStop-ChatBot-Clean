#!/usr/bin/env node
/**
 * Resend the current 7-day weekly digest to specific emails (e.g. after SMTP rate limits).
 * Only sends if the address matches an active user with weekly_digest_subscribed = true.
 *
 * Usage:
 *   node scripts/resend-weekly-digest-to-emails.js email1 "email+tag@domain.com" ...
 *
 * Optional: RESEND_DIGEST_DELAY_MS (default 8000) pause between sends to avoid Gmail 454 limits.
 */

require('dotenv').config();
const path = require('path');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const {
  getFullDigestForEmail,
  buildDigestEmailHtml,
  getActiveDigestAdBanners,
  plainTextLinesForAdBanners
} = require(path.join(__dirname, '../server/services/weeklyDigestEmail'));
const { createToken } = require(path.join(__dirname, '../server/services/digestPreferences'));
const {
  createWeeklyDigestOpenToken,
  weeklyDigestOpenPixelUrl
} = require(path.join(__dirname, '../server/services/emailOpenTracking'));
const { logWeeklyDigestSend } = require(path.join(__dirname, '../server/services/weeklyDigestSendLog'));

const delayMs = parseInt(process.env.RESEND_DIGEST_DELAY_MS || '8000', 10);

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const rawArgs = process.argv.slice(2).filter(Boolean);
  if (rawArgs.length === 0) {
    console.error('Usage: node scripts/resend-weekly-digest-to-emails.js <email> [email ...]');
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
  });

  try {
    console.log('[Resend] Loading digest & banners...');
    const [digest, adBanners] = await Promise.all([
      getFullDigestForEmail(pool),
      getActiveDigestAdBanners(pool)
    ]);

    const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
    const fromDate = digest.period_start.slice(0, 10);
    const toDate = digest.period_end.slice(0, 10);
    const digestLink = `${appUrl}/trend-spotter?view=trends&from=${fromDate}&to=${toDate}`;

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
    const from = `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;

    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (let i = 0; i < rawArgs.length; i++) {
      const emailNorm = rawArgs[i].trim().toLowerCase();
      if (!emailNorm) continue;

      const userResult = await pool.query(
        `SELECT id, email, name FROM users
         WHERE LOWER(email) = $1 AND status = 'active' AND COALESCE(weekly_digest_subscribed, false) = true`,
        [emailNorm]
      );
      const u = userResult.rows[0];
      if (!u) {
        console.warn(`[Resend] Skip (not found / not active / not subscribed): ${emailNorm}`);
        skipped++;
        continue;
      }

      const displayName = (u.name && u.name.trim()) ? u.name.trim() : u.email;
      const token = createToken(u.id);
      const unsubscribeUrl = `${appUrl}/digest-preferences?action=unsubscribe&token=${encodeURIComponent(token)}`;
      const openToken = createWeeklyDigestOpenToken(u.id, digest.period_start, digest.period_end);
      const openTrackingPixelUrl = weeklyDigestOpenPixelUrl(appUrl, openToken);
      const html = buildDigestEmailHtml(digest, displayName, appUrl, {
        unsubscribeUrl,
        adBanners,
        openTrackingPixelUrl
      });
      const textBody =
        `Weekly Trend Digest: ${digest.total_trends} trends, ${digest.total_videos} videos. View trends in app: ${digestLink}` +
        plainTextLinesForAdBanners(adBanners);

      try {
        await transporter.sendMail({
          from,
          to: u.email,
          subject: 'Weekly Trend Digest (ShowStop AI)',
          text: textBody,
          html
        });
        await logWeeklyDigestSend(pool, {
          userId: u.id,
          periodStartIso: digest.period_start,
          periodEndIso: digest.period_end
        });
        sent++;
        console.log(`[Resend] Sent to ${u.email}`);
      } catch (err) {
        failed++;
        console.error(`[Resend] Failed to send to ${u.email}:`, err.message);
      }

      if (i < rawArgs.length - 1 && delayMs > 0) {
        console.log(`[Resend] Waiting ${delayMs}ms before next send...`);
        await sleep(delayMs);
      }
    }

    console.log(`[Resend] Done. Sent: ${sent}, Failed: ${failed}, Skipped: ${skipped}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[Resend] Error:', err);
  process.exit(1);
});
