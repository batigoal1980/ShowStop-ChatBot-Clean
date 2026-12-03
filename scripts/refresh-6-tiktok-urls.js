#!/usr/bin/env node
/**
 * Refresh the 6 TikTok videos that were not refreshed (library IDs 345, 359, 352, 233, 230, 258).
 * Uses the same 5 unique source_urls (one URL appears in two library rows).
 *
 * Usage: node scripts/refresh-6-tiktok-urls.js [--apply]
 */

const { spawn } = require('child_process');
const path = require('path');

const URLS = [
  'https://www.tiktok.com/@lizzydrizzy1/video/7594701881784519949',
  'https://www.tiktok.com/@kristy.sarah/video/6896608357105356038',
  'https://www.tiktok.com/@chillwit.e3.pt2/video/7597568241627630861',
  'https://www.tiktok.com/@lunchly/video/7417127035400768814',
  'https://www.tiktok.com/@lunchly/video/7433470902949432622'
];

const urlsArg = '--urls=' + URLS.join(',');
const scriptPath = path.join(__dirname, 'refresh-all-videos-apify-gemini.js');
const args = [scriptPath, '--batch=6', urlsArg].concat(process.argv.includes('--apply') ? ['--apply'] : []);

console.log('Running refresh for', URLS.length, 'TikTok URL(s)...');
console.log('URLs:', URLS.join('\n     '));
console.log('');
const child = spawn(process.execPath, args, {
  stdio: 'inherit',
  cwd: path.dirname(__dirname)
});
child.on('exit', (code) => process.exit(code != null ? code : 0));
