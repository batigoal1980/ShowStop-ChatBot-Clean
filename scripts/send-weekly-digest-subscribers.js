#!/usr/bin/env node
/**
 * Send Weekly Trend Digest to all users with weekly_digest_subscribed = true.
 * Uses last 7 days of approved trends. Intended to run every Sunday at 12p PT (e.g. via cron).
 *
 * Export runWeeklyDigest() for in-process use (e.g. cron-scheduler) to avoid spawning a second
 * Node process — on small containers a child `node` can fail during startup (uv_thread_create).
 *
 * Throttling: pauses between each send to reduce SMTP rate limits (e.g. Gmail 454).
 * Set WEEKLY_DIGEST_SEND_DELAY_MS (default 6000). Use 0 to disable.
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @returns {Promise<{ sent: number, failed: number, skippedNoSubscribers: boolean }>}
 */
async function runWeeklyDigest() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
  });

  try {
    console.log('[Weekly Digest] Fetching subscribers and full digest...');
    const [subscribersResult, digest, adBanners] = await Promise.all([
      pool.query('SELECT id, email, name FROM users WHERE weekly_digest_subscribed = true AND status = \'active\''),
      getFullDigestForEmail(pool),
      getActiveDigestAdBanners(pool)
    ]);
    const subscribers = subscribersResult.rows;
    if (subscribers.length === 0) {
      console.log('[Weekly Digest] No subscribers. Exiting.');
      return { sent: 0, failed: 0, skippedNoSubscribers: true };
    }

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

    const parsedDelay = parseInt(process.env.WEEKLY_DIGEST_SEND_DELAY_MS || '6000', 10);
    const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 6000;
    if (delayMs > 0) {
      const approxMin = ((subscribers.length - 1) * delayMs) / 60000;
      console.log(
        `[Weekly Digest] Throttling: ${delayMs}ms between sends (~${approxMin.toFixed(1)} min spacing for ${subscribers.length} recipients). Set WEEKLY_DIGEST_SEND_DELAY_MS=0 to disable.`
      );
    }

    let sent = 0;
    let failed = 0;
    for (let i = 0; i < subscribers.length; i++) {
      const u = subscribers[i];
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
          subject: `🔥 ShowStop AI: ${digest.total_trends} trends going viral this week (${digest.total_views_formatted} views)`,
          text: textBody,
          html
        });
        await logWeeklyDigestSend(pool, {
          userId: u.id,
          periodStartIso: digest.period_start,
          periodEndIso: digest.period_end
        });
        sent++;
        console.log(`[Weekly Digest] Sent to ${u.email}`);
      } catch (err) {
        failed++;
        console.error(`[Weekly Digest] Failed to send to ${u.email}:`, err.message);
      }

      if (i < subscribers.length - 1 && delayMs > 0) {
        await sleep(delayMs);
      }
    }

    console.log(`[Weekly Digest] Done. Sent: ${sent}, Failed: ${failed}`);
    return { sent, failed, skippedNoSubscribers: false };
  } finally {
    await pool.end();
  }
}

module.exports = { runWeeklyDigest };

if (require.main === module) {
  runWeeklyDigest()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Weekly Digest] Error:', err);
      process.exit(1);
    });
}
