#!/usr/bin/env node
/**
 * Send transactional emails for new accounts (Day 1, Day 3) and new paying customers (Day 1).
 * Run daily via cron (e.g. 9:00 AM PT). Uses users.created_at and users.first_paid_at.
 *
 * Export runTransactionalEmails() for in-process use (cron-scheduler) to avoid spawning a second
 * Node process on constrained hosts (same uv_thread_create issue as weekly digest).
 *
 * Throttling: TRANSACTIONAL_EMAIL_SEND_DELAY_MS after each send attempt (default 3000). Set 0 to disable.
 */

require('dotenv').config();
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

const APP_URL = process.env.APP_URL || 'https://app.showstop.ai';
const FROM_NAME = process.env.SMTP_FROM_NAME || 'ShowStop';
const FROM_EMAIL = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

const EMAIL_TYPES = {
  NEW_ACCOUNT_DAY1: 'new_account_day1',
  NEW_ACCOUNT_DAY3: 'new_account_day3',
  PAYING_DAY1: 'paying_day1'
};

function wrapHtml(body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">${body}</body></html>`;
}

const EMAILS = {
  [EMAIL_TYPES.NEW_ACCOUNT_DAY1]: {
    subject: "See what's trending. Swipe the brief.",
    text: `Hi!! You're in. ShowStop tracks what's going viral on TikTok and Instagram before it peaks, and turns those trends into a brief for your brand.

Here's how to get your first brief in under 5 minutes:

Browse the trend feed
Your dashboard shows trending sounds, formats, and filters ranked by momentum. Filter by platform, category, or how fast something's climbing.

Pick a trend that fits your brand
Click into any trend to see what's driving it, who's using it, and why it's working.

Generate your brief
Hit "Create Brief" and we'll turn the trend into a ready-to-brief format (angle, hook, format specs, and suggested execution). Add it to the Content Board, where you can update progress and share it directly with your team.

Build your own swipe file
Use our Chrome extension to sync your TikTok and Instagram bookmarks to your swipe file. Tag, share, and turn inspiration videos into briefs.

Questions? Let me know - I want to help you grow your socials!

Thanks!
Anneliese`,
    getHtml: () => wrapHtml(`
      <p>Hi!! You're in. ShowStop tracks what's going viral on TikTok and Instagram before it peaks, and turns those trends into a brief for your brand.</p>
      <p><strong>Here's how to get your first brief in under 5 minutes:</strong></p>
      <p><strong>Browse the trend feed</strong><br>Your dashboard shows trending sounds, formats, and filters ranked by momentum. Filter by platform, category, or how fast something's climbing.</p>
      <p><strong>Pick a trend that fits your brand</strong><br>Click into any trend to see what's driving it, who's using it, and why it's working.</p>
      <p><strong>Generate your brief</strong><br>Hit "Create Brief" and we'll turn the trend into a ready-to-brief format (angle, hook, format specs, and suggested execution). Add it to the Content Board, where you can update progress and share it directly with your team.</p>
      <p><strong>Build your own swipe file</strong><br>Use our Chrome extension to sync your TikTok and Instagram bookmarks to your swipe file. Tag, share, and turn inspiration videos into briefs.</p>
      <p>Questions? Let me know - I want to help you grow your socials!</p>
      <p>Thanks!<br>Anneliese</p>
      <p><a href="${APP_URL}">Open ShowStop</a></p>
    `)
  },
  [EMAIL_TYPES.NEW_ACCOUNT_DAY3]: {
    subject: 'Create your next viral video',
    text: `Great to meet you! I'm Anneliese, co-founder ShowStop.

Most people come in from one of two places. Either they are drowning in content requests and need to brief faster, or they spend way too long on TikTok trying to figure out what's actually worth making.

Either way, the best way to get started is find a trend in the feed, hit "Create Brief," and add your favorite to the Content Board. That's the moment it usually clicks.

What got you interested in ShowStop? Just hit reply or book 15 minutes with me to run through the best set up!

Cheers,
Anneliese`,
    getHtml: () => wrapHtml(`
      <p>Great to meet you! I'm Anneliese, co-founder ShowStop.</p>
      <p>Most people come in from one of two places. Either they are drowning in content requests and need to brief faster, or they spend way too long on TikTok trying to figure out what's actually worth making.</p>
      <p>Either way, the best way to get started is find a trend in the feed, hit "Create Brief," and add your favorite to the Content Board. That's the moment it usually clicks.</p>
      <p>What got you interested in ShowStop? Just hit reply or <a href="https://calendar.app.google/GNhWsU64eYxzgkNy7">book 15 minutes with me</a> to run through the best set up!</p>
      <p>Cheers,<br>Anneliese</p>
      <p><a href="${APP_URL}">Open ShowStop</a></p>
    `)
  },
  [EMAIL_TYPES.PAYING_DAY1]: {
    subject: "You're in - now let's start briefing!",
    text: `Hi! Saw you've been using ShowStop for trends - love it.

You can also drop any competitor or inspo video into the Swipe File to instantly generate a brief and then use the Content Board to manage your social production calendar.

Would love to walk you through the workflow if it sounds helpful.

You can grab 15 mins with me here - https://calendar.app.google/GNhWsU64eYxzgkNy7

Thanks!
Anneliese`,
    getHtml: () => wrapHtml(`
      <p>Hi! Saw you've been using ShowStop for trends - love it.</p>
      <p>You can also drop any competitor or inspo video into the Swipe File to instantly generate a brief and then use the Content Board to manage your social production calendar.</p>
      <p>Would love to walk you through the workflow if it sounds helpful.</p>
      <p>You can <a href="https://calendar.app.google/GNhWsU64eYxzgkNy7">grab 15 mins with me here</a>.</p>
      <p>Thanks!<br>Anneliese</p>
      <p><a href="${APP_URL}">Open ShowStop</a></p>
    `)
  }
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @returns {Promise<{ sent: number, failed: number }>}
 */
async function runTransactionalEmails() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
  });

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
  });

  const parsedDelay = parseInt(process.env.TRANSACTIONAL_EMAIL_SEND_DELAY_MS || '3000', 10);
  const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 3000;

  async function recordSent(userId, emailType) {
    await pool.query(
      'INSERT INTO transactional_email_sent (user_id, email_type) VALUES ($1, $2) ON CONFLICT (user_id, email_type) DO NOTHING',
      [userId, emailType]
    );
  }

  async function sendOne(toEmail, emailType) {
    const config = EMAILS[emailType];
    if (!config) throw new Error(`Unknown email type: ${emailType}`);
    const from = `"${FROM_NAME}" <${FROM_EMAIL}>`;
    await transporter.sendMail({
      from,
      to: toEmail,
      subject: config.subject,
      text: config.text,
      html: config.getHtml()
    });
  }

  async function maybeThrottle() {
    if (delayMs > 0) await sleep(delayMs);
  }

  try {
    const now = new Date();
    const windowStart24 = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const windowEnd24 = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const windowStart72 = new Date(now.getTime() - 96 * 60 * 60 * 1000);
    const windowEnd72 = new Date(now.getTime() - 72 * 60 * 60 * 1000);

    let sent = 0;
    let failed = 0;

    // Day 1 new account: created between 24h and 48h ago
    const day1New = await pool.query(
      `SELECT u.id, u.email, u.name FROM users u
     WHERE u.status = 'active'
       AND u.created_at >= $1 AND u.created_at < $2
       AND NOT EXISTS (SELECT 1 FROM transactional_email_sent t WHERE t.user_id = u.id AND t.email_type = $3)`,
      [windowStart24, windowEnd24, EMAIL_TYPES.NEW_ACCOUNT_DAY1]
    );
    for (const u of day1New.rows) {
      try {
        await sendOne(u.email, EMAIL_TYPES.NEW_ACCOUNT_DAY1);
        await recordSent(u.id, EMAIL_TYPES.NEW_ACCOUNT_DAY1);
        sent++;
        console.log(`[Transactional] Sent new_account_day1 to ${u.email}`);
      } catch (err) {
        failed++;
        console.error(`[Transactional] Failed new_account_day1 to ${u.email}:`, err.message);
      }
      await maybeThrottle();
    }

    // Day 3 new account: created between 72h and 96h ago
    const day3New = await pool.query(
      `SELECT u.id, u.email, u.name FROM users u
     WHERE u.status = 'active'
       AND u.created_at >= $1 AND u.created_at < $2
       AND NOT EXISTS (SELECT 1 FROM transactional_email_sent t WHERE t.user_id = u.id AND t.email_type = $3)`,
      [windowStart72, windowEnd72, EMAIL_TYPES.NEW_ACCOUNT_DAY3]
    );
    for (const u of day3New.rows) {
      try {
        await sendOne(u.email, EMAIL_TYPES.NEW_ACCOUNT_DAY3);
        await recordSent(u.id, EMAIL_TYPES.NEW_ACCOUNT_DAY3);
        sent++;
        console.log(`[Transactional] Sent new_account_day3 to ${u.email}`);
      } catch (err) {
        failed++;
        console.error(`[Transactional] Failed new_account_day3 to ${u.email}:`, err.message);
      }
      await maybeThrottle();
    }

    // Paying Day 1: first_paid_at between 24h and 48h ago (only if column exists)
    try {
      const payingDay1 = await pool.query(
        `SELECT u.id, u.email, u.name FROM users u
       WHERE u.status = 'active'
         AND u.first_paid_at IS NOT NULL
         AND u.first_paid_at >= $1 AND u.first_paid_at < $2
         AND NOT EXISTS (SELECT 1 FROM transactional_email_sent t WHERE t.user_id = u.id AND t.email_type = $3)`,
        [windowStart24, windowEnd24, EMAIL_TYPES.PAYING_DAY1]
      );
      for (const u of payingDay1.rows) {
        try {
          await sendOne(u.email, EMAIL_TYPES.PAYING_DAY1);
          await recordSent(u.id, EMAIL_TYPES.PAYING_DAY1);
          sent++;
          console.log(`[Transactional] Sent paying_day1 to ${u.email}`);
        } catch (err) {
          failed++;
          console.error(`[Transactional] Failed paying_day1 to ${u.email}:`, err.message);
        }
        await maybeThrottle();
      }
    } catch (e) {
      if (e.message && e.message.includes('first_paid_at')) {
        console.log('[Transactional] first_paid_at column not found; run migration and backfill. Skipping paying_day1.');
      } else {
        throw e;
      }
    }

    console.log(`[Transactional] Done. Sent: ${sent}, Failed: ${failed}`);
    return { sent, failed };
  } finally {
    await pool.end();
  }
}

module.exports = { runTransactionalEmails, EMAIL_TYPES };

if (require.main === module) {
  runTransactionalEmails()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Transactional] Error:', err);
      process.exit(1);
    });
}
