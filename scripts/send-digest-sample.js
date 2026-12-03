#!/usr/bin/env node
/**
 * One-off: send a sample weekly digest to a single address (for preview/testing).
 * Usage: node scripts/send-digest-sample.js user@example.com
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

async function main() {
  const toEmail = process.argv[2];
  if (!toEmail) {
    console.error('Usage: node send-digest-sample.js <email>');
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
  });

  try {
    console.log(`[Sample Digest] Building digest for ${toEmail}...`);
    const [digest, adBanners] = await Promise.all([
      getFullDigestForEmail(pool),
      getActiveDigestAdBanners(pool)
    ]);

    const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
    const fromDate = digest.period_start.slice(0, 10);
    const toDate   = digest.period_end.slice(0, 10);
    const digestLink = `${appUrl}/trend-spotter?view=trends&from=${fromDate}&to=${toDate}`;

    const html = buildDigestEmailHtml(digest, toEmail, appUrl, { adBanners });
    const subject = `🔥 ShowStop AI: ${digest.total_trends} trends going viral this week (${digest.total_views_formatted} views)`;
    const textBody = `Weekly Trend Digest: ${digest.total_trends} trends, ${digest.total_videos} videos. View: ${digestLink}` +
      plainTextLinesForAdBanners(adBanners);

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
    const from = `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;

    console.log(`[Sample Digest] Subject: ${subject}`);
    console.log(`[Sample Digest] Trends: ${digest.total_trends}, Views: ${digest.total_views_formatted}`);
    console.log(`[Sample Digest] Sending...`);

    await transporter.sendMail({ from, to: toEmail, subject, text: textBody, html });
    console.log(`[Sample Digest] ✅ Sent to ${toEmail}`);
  } finally {
    await pool.end();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
