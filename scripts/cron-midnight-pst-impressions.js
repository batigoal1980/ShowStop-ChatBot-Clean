#!/usr/bin/env node
/**
 * Cron entrypoint (DISABLED).
 * Previously ran at midnight PST: fetch trend impressions, compute momentum, fetch brand impressions.
 * Those jobs have been removed; this script now exits without running anything.
 * Remove or unschedule any cron that invokes this (e.g. Railway cron).
 */
console.log('[cron-midnight-pst-impressions] Disabled. No jobs run.');
process.exit(0);
