#!/usr/bin/env node
/**
 * Asset Analysis Asset Analysis Cron Scheduler
 * 
 * This service runs continuously and executes the Asset Analysis asset labeling
 * script daily at midnight PST using node-cron.
 */

const cron = require('node-cron');
const { spawn } = require('child_process');
const path = require('path');
require('dotenv').config();

// Cron schedule: 12:00 AM PST daily (midnight PST)
// PST is UTC-8, so midnight PST = 8:00 AM UTC
const CRON_SCHEDULE = process.env.ASSET_ANALYSIS_CRON_SCHEDULE || '0 8 * * *'; // Daily at 8:00 AM UTC (midnight PST)

console.log('🕐 Asset Analysis Asset Analysis Cron Scheduler');
console.log('============================================');
console.log(`📅 Schedule: ${CRON_SCHEDULE} (12:00 AM PST daily)`);
console.log(`⚡ Command: node scripts/asset-labeling-cron.js`);
console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
console.log(`🕒 Current time PST: ${new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PST`);
console.log(`🕒 Current time UTC: ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC`);
console.log('🔄 Service starting... waiting for scheduled execution');
console.log('');

// Schedule the Asset Analysis asset labeling task
console.log(`⏰ Scheduling cron job with pattern: ${CRON_SCHEDULE}`);
console.log(`📍 Timezone: UTC (runs at midnight PST)`);
console.log(`🔄 Cron job registered successfully - will execute at 12:00 AM PST daily`);
console.log('');

cron.schedule(CRON_SCHEDULE, () => {
  const timestamp = new Date().toISOString();
  const pstTimestamp = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const utcTimestamp = new Date().toLocaleString('en-US', { timeZone: 'UTC' });
  console.log(`\n🚀 [${timestamp}] Starting Asset Analysis asset analysis...`);
  console.log(`📅 PST Time: ${pstTimestamp} (target timezone)`);
  console.log(`📅 UTC Time: ${utcTimestamp} (cron timezone)`);
  
  // Execute the asset labeling script
  const scriptPath = path.join(__dirname, 'asset-labeling-cron.js');
  const process = spawn('node', [scriptPath], {
    stdio: 'inherit',
    cwd: path.dirname(__dirname)
  });
  
  process.on('close', (code) => {
    const endTimestamp = new Date().toISOString();
    if (code === 0) {
      console.log(`\n✅ [${endTimestamp}] Asset Analysis asset analysis completed successfully`);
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

// Add a heartbeat every 6 hours to confirm the service is alive
cron.schedule('0 */6 * * *', () => {
  const heartbeatTime = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  console.log(`💓 [HEARTBEAT] Asset Analysis cron scheduler alive at ${heartbeatTime} PST`);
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
  console.log('\n👋 Shutting down Asset Analysis cron scheduler...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\n👋 Shutting down Asset Analysis cron scheduler...');
  process.exit(0);
});

