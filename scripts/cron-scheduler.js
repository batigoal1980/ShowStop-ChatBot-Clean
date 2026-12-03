#!/usr/bin/env node
/**
 * Railway Cron Scheduler for Asset Analysis Asset Analysis
 * 
 * This service runs continuously on Railway and executes the Asset Analysis asset 
 * labeling script for all accounts (3 accounts, last 90 days) daily at midnight PST using node-cron.
 */

const cron = require('node-cron');
const { spawn } = require('child_process');
const path = require('path');
require('dotenv').config();

// Cron schedule: 12:00 AM PST daily (midnight PST = 8:00 AM UTC)
const CRON_SCHEDULE = process.env.ASSET_ANALYSIS_CRON_SCHEDULE || '0 8 * * *'; // Daily at 8:00 AM UTC (midnight PST)

console.log('🕐 Railway Cron Scheduler for Asset Analysis Asset Analysis');
console.log('========================================================');
console.log(`📅 Schedule: ${CRON_SCHEDULE} (12:00 AM PST daily)`);
console.log(`⚡ Command: node scripts/process-all-accounts-asset-analysis.js`);
console.log(`📊 Processing: 3 accounts (last 90 days)`);
console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
console.log(`🕒 Current time PST: ${new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PST`);
console.log(`🕒 Current time UTC: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC`);
console.log('🔄 Service starting... waiting for scheduled execution');
console.log('');

// Schedule the Asset Analysis asset analysis task
console.log(`⏰ Scheduling Asset Analysis cron with pattern: ${CRON_SCHEDULE}`);
console.log(`📍 Timezone: UTC (runs at midnight PST)`);
console.log(`🔄 Asset Analysis job registered - will execute at 12:00 AM PST daily`);
console.log('');

// Weekly Trend Digest: every Sunday at noon PT (America/Los_Angeles)
// OFF by default — re-enable with WEEKLY_DIGEST_ENABLED=true
const WEEKLY_DIGEST_SCHEDULE = process.env.WEEKLY_DIGEST_CRON_SCHEDULE || '0 12 * * 0';
const weeklyDigestEnabled = ['true', '1', 'yes'].includes((process.env.WEEKLY_DIGEST_ENABLED || '').trim().toLowerCase());
cron.schedule(WEEKLY_DIGEST_SCHEDULE, async () => {
  const ts = new Date().toISOString();
  const pst = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  if (!weeklyDigestEnabled) {
    console.log(`\n📧 [${ts}] Weekly Trend Digest skipped (disabled; set WEEKLY_DIGEST_ENABLED=true to enable). PST: ${pst}`);
    return;
  }
  console.log(`\n📧 [${ts}] Starting Weekly Trend Digest for subscribers...`);
  console.log(`📅 PST: ${pst}`);
  // Run in-process (do not spawn a second `node`). On constrained hosts (e.g. small Railway
  // containers) a child Node can abort during startup: uv_thread_create failed in WorkerThreadsTaskRunner.
  try {
    const { runWeeklyDigest } = require(path.join(__dirname, 'send-weekly-digest-subscribers.js'));
    await runWeeklyDigest();
    console.log(`\n✅ [${new Date().toISOString()}] Weekly digest run completed`);
  } catch (err) {
    console.error(`\n❌ [${new Date().toISOString()}] Weekly digest run failed:`, err && err.message ? err.message : err);
    if (err && err.stack) console.error(err.stack);
  }
}, { timezone: 'America/Los_Angeles' });
console.log(`⏰ Weekly Digest cron: ${WEEKLY_DIGEST_SCHEDULE} (Sunday 12p PT, America/Los_Angeles)`);
console.log(`   Sends: ${weeklyDigestEnabled ? 'ON (env)' : 'OFF (default)'} — enable with WEEKLY_DIGEST_ENABLED=true`);
console.log(`   Throttle: WEEKLY_DIGEST_SEND_DELAY_MS=${process.env.WEEKLY_DIGEST_SEND_DELAY_MS || '6000'} (pause between each recipient; set 0 to disable)`);
console.log(`   Current PST: ${new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })}`);
console.log('');

// Transactional emails: new account Day 1/Day 3, paying Day 1 — daily at 9:00 AM PT
const TRANSACTIONAL_EMAIL_SCHEDULE = process.env.TRANSACTIONAL_EMAIL_CRON_SCHEDULE || '0 9 * * *';
cron.schedule(TRANSACTIONAL_EMAIL_SCHEDULE, async () => {
  const ts = new Date().toISOString();
  const pst = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  console.log(`\n📧 [${ts}] Starting transactional emails (new account Day 1/3, paying Day 1)...`);
  console.log(`📅 PST: ${pst}`);
  try {
    const { runTransactionalEmails } = require(path.join(__dirname, 'send-transactional-emails.js'));
    await runTransactionalEmails();
    console.log(`\n✅ [${new Date().toISOString()}] Transactional emails run completed`);
  } catch (err) {
    console.error(`\n❌ [${new Date().toISOString()}] Transactional emails run failed:`, err && err.message ? err.message : err);
    if (err && err.stack) console.error(err.stack);
  }
}, { timezone: 'America/Los_Angeles' });
console.log(`⏰ Transactional emails cron: ${TRANSACTIONAL_EMAIL_SCHEDULE} (9:00 AM PT daily, America/Los_Angeles)`);
console.log(`   Throttle: TRANSACTIONAL_EMAIL_SEND_DELAY_MS=${process.env.TRANSACTIONAL_EMAIL_SEND_DELAY_MS || '3000'} (after each send; set 0 to disable)`);
console.log('');

// Friday personalized brief digest: 9:00 AM PT — OFF by default; re-enable via WEEKLY_BRIEF_DIGEST_ENABLED=true
const WEEKLY_BRIEF_DIGEST_SCHEDULE = process.env.WEEKLY_BRIEF_DIGEST_CRON_SCHEDULE || '0 9 * * 5';
const { isWeeklyBriefDigestSendDisabled } = require(path.join(__dirname, '../server/utils/weeklyBriefDigestFlags'));
const weeklyBriefDigestDisabled = isWeeklyBriefDigestSendDisabled();
cron.schedule(WEEKLY_BRIEF_DIGEST_SCHEDULE, async () => {
  const ts = new Date().toISOString();
  const pst = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  if (weeklyBriefDigestDisabled) {
    console.log(`\n📧 [${ts}] Weekly Brief Digest skipped (Friday sends disabled via env). PST: ${pst}`);
    return;
  }
  console.log(`\n📧 [${ts}] Starting Weekly Brief Digest (Friday trends + AI briefs)...`);
  console.log(`📅 PST: ${pst}`);
  try {
    const { runWeeklyBriefDigest } = require(path.join(__dirname, 'send-weekly-brief-digest.js'));
    await runWeeklyBriefDigest();
    console.log(`\n✅ [${new Date().toISOString()}] Weekly brief digest run completed`);
  } catch (err) {
    console.error(`\n❌ [${new Date().toISOString()}] Weekly brief digest run failed:`, err && err.message ? err.message : err);
    if (err && err.stack) console.error(err.stack);
  }
}, { timezone: 'America/Los_Angeles' });
console.log(`⏰ Weekly Brief Digest cron: ${WEEKLY_BRIEF_DIGEST_SCHEDULE} (Friday 9:00 AM PT, America/Los_Angeles)`);
console.log(`   Sends: ${weeklyBriefDigestDisabled ? 'OFF (default)' : 'ON (env)'} — enable with WEEKLY_BRIEF_DIGEST_ENABLED=true`);
console.log(`   Throttle: WEEKLY_BRIEF_DIGEST_SEND_DELAY_MS=${process.env.WEEKLY_BRIEF_DIGEST_SEND_DELAY_MS || '8000'} (pause between recipients; set 0 to disable)`);
console.log('');

cron.schedule(CRON_SCHEDULE, () => {
  const timestamp = new Date().toISOString();
  const pstTimestamp = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const utcTimestamp = new Date().toLocaleString('en-US', { timeZone: 'UTC' });
  console.log(`\n🚀 [${timestamp}] Starting Asset Analysis asset analysis for all accounts...`);
  console.log(`📅 PST Time: ${pstTimestamp} (target timezone)`);
  console.log(`📅 UTC Time: ${utcTimestamp} (cron timezone)`);
  
  // Execute the batch asset labeling script for all accounts
  const scriptPath = path.join(__dirname, 'process-all-accounts-asset-analysis.js');
  const process = spawn('node', [scriptPath], {
    stdio: 'inherit',
    cwd: path.dirname(__dirname)
  });
  
  process.on('close', (code) => {
    const endTimestamp = new Date().toISOString();
    if (code === 0) {
      console.log(`\n✅ [${endTimestamp}] Asset Analysis asset analysis completed successfully for all accounts`);
      console.log('💾 Asset analyses have been saved to the database');
    } else {
      console.error(`\n❌ [${endTimestamp}] Asset Analysis asset analysis failed with exit code ${code}`);
    }
    console.log('\n⏰ Next execution scheduled for tomorrow at 12:00 AM PST');
  });
  
  process.on('error', (error) => {
    const errorTimestamp = new Date().toISOString();
    console.error(`\n💥 [${errorTimestamp}] Failed to start asset analysis process:`, error.message);
  });
}, {
  timezone: "UTC" // Use UTC timezone, schedule set to 8:00 AM UTC = midnight PST
});

// No web server needed for cron scheduler - just run the cron job
// Manual trigger can be added to main server if needed later

console.log('🌐 Cron scheduler running without web server (no port conflicts)');

// Add a heartbeat every 6 hours to confirm the service is alive
cron.schedule('0 */6 * * *', () => {
  const heartbeatTime = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  console.log(`💓 [HEARTBEAT] Cron scheduler alive at ${heartbeatTime} PST`);
}, {
  timezone: "UTC"
});

// Log next execution time
const now = new Date();
const nowUTC = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));

// Calculate next 8:00 AM UTC (midnight PST)
let nextExecution = new Date(nowUTC);
nextExecution.setHours(8, 0, 0, 0); // Set to 8:00 AM UTC

// If it's already past 8:00 AM UTC today, move to tomorrow
if (nextExecution <= nowUTC) {
  nextExecution.setDate(nextExecution.getDate() + 1);
}

console.log(`📅 Next scheduled execution: ${nextExecution.toLocaleString('en-US', { timeZone: 'UTC' })} UTC`);
console.log(`📅 (Equivalent PST time: ${nextExecution.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PST)`);

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('\n👋 Shutting down cron scheduler...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\n👋 Shutting down cron scheduler...');
  process.exit(0);
});
