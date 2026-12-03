#!/usr/bin/env node
/**
 * Friday personalized brief digest: users with complete brand settings, top 3 trends + AI briefs.
 * Run via cron (e.g. Friday 9am PT). Throttle with WEEKLY_BRIEF_DIGEST_SEND_DELAY_MS (default 8000).
 *
 * Test one inbox (bypasses weekly idempotency; does not write t_weekly_brief_digest_sends):
 *   WEEKLY_BRIEF_DIGEST_TEST_EMAIL=you@example.com node scripts/send-weekly-brief-digest.js
 *
 * Bulk / cron sends run by default. Turn off with:
 *   WEEKLY_BRIEF_DIGEST_DISABLED=true
 *   or WEEKLY_BRIEF_DIGEST_ENABLED=false
 * Test sends (WEEKLY_BRIEF_DIGEST_TEST_EMAIL) ignore disable flags.
 *
 * Requires migration: scripts/migrations/add-weekly-brief-digest.sql
 */

require('dotenv').config();
const path = require('path');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const { getApprovedTrendSummariesLast7Days } = require(path.join(
  __dirname,
  '../server/services/weeklyDigestEmail'
));
const { buildUserBriefDigestEmail } = require(path.join(
  __dirname,
  '../server/services/weeklyBriefDigest'
));
const { persistBriefDigestItems } = require(path.join(
  __dirname,
  '../server/services/briefDigestPersistence'
));
const { isWeeklyBriefDigestSendDisabled } = require(path.join(
  __dirname,
  '../server/utils/weeklyBriefDigestFlags'
));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function weekKeyLosAngeles(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

/**
 * @returns {Promise<{ sent: number, failed: number, skipped: number, skippedNoTrends: boolean }>}
 */
async function runWeeklyBriefDigest() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
  });

  try {
    const weekKey = weekKeyLosAngeles();
    const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
    const testEmailRaw = process.env.WEEKLY_BRIEF_DIGEST_TEST_EMAIL;
    const testEmailNorm =
      testEmailRaw && String(testEmailRaw).trim().toLowerCase();
    const testMode = Boolean(testEmailNorm);

    console.log(`[Brief digest] Week key (PT): ${weekKey}`);
    if (testMode) {
      console.log(
        `[Brief digest] TEST MODE: only ${testEmailRaw.trim()} — idempotency + send log skipped`
      );
    } else if (isWeeklyBriefDigestSendDisabled()) {
      console.log(
        '[Brief digest] Skipped: Friday bulk sends disabled (set WEEKLY_BRIEF_DIGEST_DISABLED or WEEKLY_BRIEF_DIGEST_ENABLED=false).'
      );
      return {
        sent: 0,
        failed: 0,
        skipped: 0,
        skippedNoTrends: false,
        skippedDisabled: true
      };
    }

    const summaries = await getApprovedTrendSummariesLast7Days(pool);
    if (summaries.length === 0) {
      console.log('[Brief digest] No approved trends in the last 7 days. Exiting.');
      return { sent: 0, failed: 0, skipped: 0, skippedNoTrends: true };
    }
    console.log(`[Brief digest] Candidate trends: ${summaries.length}`);

    const recipientsSqlWithOptOut = `
      SELECT u.id, u.email, u.name,
        b.brand_name, b.brand_description, b.target_audience, b.content_themes
      FROM users u
      INNER JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
      WHERE u.status = 'active'
        AND COALESCE(u.weekly_brief_digest_subscribed, true) = true
        AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
        AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0`;
    const recipientsSqlFallback = `
      SELECT u.id, u.email, u.name,
        b.brand_name, b.brand_description, b.target_audience, b.content_themes
      FROM users u
      INNER JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
      WHERE u.status = 'active'
        AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
        AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0`;

    let recipientsResult;
    try {
      recipientsResult = await pool.query(recipientsSqlWithOptOut);
    } catch (e) {
      if (e && e.code === '42703') {
        console.warn(
          '[Brief digest] users.weekly_brief_digest_subscribed missing — run migration; using all eligible users.'
        );
        recipientsResult = await pool.query(recipientsSqlFallback);
      } else {
        throw e;
      }
    }

    let recipients = recipientsResult.rows;
    if (testMode) {
      recipients = recipients.filter(
        (r) => String(r.email || '').toLowerCase() === testEmailNorm
      );
      if (recipients.length === 0) {
        console.log(
          `[Brief digest] Test email not eligible: ${testEmailRaw.trim()} — need active user, ` +
            `weekly_brief_digest_subscribed, and non-empty brand_name + brand_description in t_brand_settings.`
        );
        return { sent: 0, failed: 0, skipped: 0, skippedNoTrends: false };
      }
    }
    if (recipients.length === 0) {
      console.log('[Brief digest] No recipients (complete brand settings + subscribed). Exiting.');
      return { sent: 0, failed: 0, skipped: 0, skippedNoTrends: false };
    }
    console.log(`[Brief digest] Recipients: ${recipients.length}`);

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
    const from = `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;

    const parsedDelay = parseInt(process.env.WEEKLY_BRIEF_DIGEST_SEND_DELAY_MS || '8000', 10);
    const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 8000;

    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (let i = 0; i < recipients.length; i++) {
      const u = recipients[i];

      if (!testMode) {
        const already = await pool.query(
          'SELECT 1 FROM t_weekly_brief_digest_sends WHERE user_id = $1 AND week_key = $2 LIMIT 1',
          [u.id, weekKey]
        );
        if (already.rows.length > 0) {
          skipped++;
          console.log(`[Brief digest] Skip (already sent): ${u.email}`);
          continue;
        }
      }

      let payload;
      try {
        payload = await buildUserBriefDigestEmail({
          user: u,
          summaries,
          weekKey,
          appUrl
        });
      } catch (e) {
        failed++;
        console.error(`[Brief digest] Build failed for ${u.email}:`, e.message);
        continue;
      }

      if (!payload) {
        skipped++;
        console.log(`[Brief digest] Skip (no content): ${u.email}`);
        continue;
      }

      try {
        await transporter.sendMail({
          from,
          to: u.email,
          subject: `Your weekly trend briefs — ${weekKey}`,
          text: payload.text,
          html: payload.html
        });
        if (!testMode) {
          await pool.query(
            `INSERT INTO t_weekly_brief_digest_sends (user_id, week_key, trend_ids)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id, week_key) DO NOTHING`,
            [u.id, weekKey, payload.trendIds]
          );
          if (payload.briefItems && payload.briefItems.length) {
            try {
              await persistBriefDigestItems(pool, {
                userId: u.id,
                weekKey,
                briefItems: payload.briefItems
              });
            } catch (persistErr) {
              console.warn(
                '[Brief digest] Could not persist line items (run migration add-brief-digest-review-crm-login.sql?):',
                persistErr.message
              );
            }
          }
        }
        sent++;
        console.log(`[Brief digest] Sent to ${u.email}`);
      } catch (err) {
        failed++;
        console.error(`[Brief digest] Send failed ${u.email}:`, err.message);
      }

      if (i < recipients.length - 1 && delayMs > 0) {
        await sleep(delayMs);
      }
    }

    console.log(`[Brief digest] Done. Sent: ${sent}, Failed: ${failed}, Skipped: ${skipped}`);
    return { sent, failed, skipped, skippedNoTrends: false };
  } finally {
    await pool.end();
  }
}

module.exports = { runWeeklyBriefDigest, weekKeyLosAngeles };

if (require.main === module) {
  runWeeklyBriefDigest()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Brief digest] Fatal:', err);
      process.exit(1);
    });
}
