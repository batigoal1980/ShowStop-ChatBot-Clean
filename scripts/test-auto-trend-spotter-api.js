#!/usr/bin/env node
/**
 * Test script for Auto Trend Spotter external API.
 *
 * Prerequisites:
 * - Server running (e.g. npm run server or node server/index.js)
 * - .env has AUTO_TREND_SPOTTER_API_KEY set (same value as you pass here)
 *
 * Usage:
 *   # Set env then run (tests job status only by default)
 *   BASE_URL=http://localhost:5001 \
 *   AUTO_TREND_SPOTTER_API_KEY=your_key \
 *   USER_ID=user@example.com \
 *   node scripts/test-auto-trend-spotter-api.js
 *
 *   # Test add-videos (requires a real TikTok/IG URL; takes ~90s+ per video)
 *   TEST_VIDEO_URL="https://www.tiktok.com/@user/video/123" \
 *   BASE_URL=http://localhost:5001 \
 *   AUTO_TREND_SPOTTER_API_KEY=your_key \
 *   USER_ID=user@example.com \
 *   node scripts/test-auto-trend-spotter-api.js --add-videos
 *
 *   # Test create-trend (requires 3+ library video IDs for USER_ID)
 *   TEST_VIDEO_IDS=101,102,103 \
 *   BASE_URL=http://localhost:5001 \
 *   AUTO_TREND_SPOTTER_API_KEY=your_key \
 *   USER_ID=user@example.com \
 *   node scripts/test-auto-trend-spotter-api.js --create-trend
 *
 *   # Combo: batch add URLs + create trend in one call (one job to poll). Need 3+ URLs in TEST_VIDEO_URLS.
 *   TEST_VIDEO_URLS="https://tiktok.com/...,https://tiktok.com/...,https://instagram.com/..." \
 *   TREND_NAME="My test trend" \
 *   BASE_URL=http://localhost:5001 AUTO_TREND_SPOTTER_API_KEY=your_key USER_ID=user@example.com \
 *   node scripts/test-auto-trend-spotter-api.js --videos-and-trend
 *
 *   # Run both (add-videos first; then get library IDs and run create-trend separately)
 *   node scripts/test-auto-trend-spotter-api.js --add-videos --create-trend
 */

require('dotenv').config();

const BASE_URL = process.env.BASE_URL || 'http://localhost:5001';
const API_KEY = process.env.AUTO_TREND_SPOTTER_API_KEY;
const USER_ID = process.env.USER_ID || process.env.AUTO_TREND_SPOTTER_DEFAULT_USER_ID;
const TEST_VIDEO_URL = process.env.TEST_VIDEO_URL;
const TEST_VIDEO_URLS = process.env.TEST_VIDEO_URLS ? process.env.TEST_VIDEO_URLS.split(',').map(s => s.trim()).filter(Boolean) : [];
const TEST_VIDEO_IDS = process.env.TEST_VIDEO_IDS
  ? process.env.TEST_VIDEO_IDS.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))
  : [];

const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 600000; // 10 min for add-videos

const args = process.argv.slice(2);
const doAddVideos = args.includes('--add-videos');
const doCreateTrend = args.includes('--create-trend');
const doVideosAndTrend = args.includes('--videos-and-trend');
const TREND_NAME = process.env.TREND_NAME || `Test trend ${Date.now()}`;

function log(msg, data = null) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
  if (data != null) console.log(JSON.stringify(data, null, 2));
}

function headers() {
  const h = { 'Content-Type': 'application/json' };
  if (API_KEY) h['x-api-key'] = API_KEY;
  return h;
}

async function fetchJson(method, path, body = undefined) {
  const url = `${BASE_URL.replace(/\/$/, '')}${path}`;
  const opt = { method, headers: headers() };
  if (body !== undefined) opt.body = JSON.stringify(body);
  const res = await fetch(url, opt);
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Invalid JSON: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  return data;
}

async function pollJobUntilDone(jobId, label = 'Job') {
  const start = Date.now();
  while (Date.now() - start < POLL_TIMEOUT_MS) {
    const data = await fetchJson('GET', `/api/trend-spotter/jobs/${jobId}`);
    const job = data.job || data;
    const status = job.status;
    log(`${label} ${jobId}: ${status}`);
    if (status === 'completed') return { ok: true, job };
    if (status === 'failed') return { ok: false, error: job.error || 'Unknown error', job };
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error(`Poll timeout after ${POLL_TIMEOUT_MS / 1000}s`);
}

async function testAddVideos() {
  const urls = TEST_VIDEO_URLS.length > 0 ? TEST_VIDEO_URLS : (TEST_VIDEO_URL ? [TEST_VIDEO_URL] : []);
  if (urls.length === 0 || urls.every(u => !u.includes('tiktok.com') && !u.includes('instagram.com'))) {
    log('Skip add-videos: set TEST_VIDEO_URL or TEST_VIDEO_URLS (comma-separated) to TikTok or Instagram video URL(s)');
    return null;
  }
  log('Test POST /api/trend-spotter/external/videos', { urlCount: urls.length, userId: USER_ID });
  const data = await fetchJson('POST', '/api/trend-spotter/external/videos', {
    urls,
    userId: USER_ID
  });
  if (!data.success || (!data.jobId && (!data.jobIds || data.jobIds.length === 0))) {
    throw new Error('Expected success and jobId or jobIds: ' + JSON.stringify(data));
  }
  const jobIds = data.jobIds && data.jobIds.length > 0 ? data.jobIds : [data.jobId];
  log('Add-videos started', { jobIds, videoCount: data.videoCount, batchCount: data.batchCount, estimatedTimeSeconds: data.estimatedTimeSeconds });

  const allLibraryVideoIds = [];
  for (const jid of jobIds) {
    const result = await pollJobUntilDone(jid, 'Add-videos');
    if (!result.ok) throw new Error('Add-videos failed: ' + result.error);
    if (result.job.libraryVideoIds && result.job.libraryVideoIds.length > 0) {
      allLibraryVideoIds.push(...result.job.libraryVideoIds);
    }
  }
  log('Add-videos completed', { totalVideos: allLibraryVideoIds.length, libraryVideoIds: allLibraryVideoIds });
  if (allLibraryVideoIds.length > 0) {
    log('Use these video IDs for create-trend (need 3+): ' + allLibraryVideoIds.join(', '));
  }
  return { libraryVideoIds: allLibraryVideoIds };
}

async function testVideosAndTrend() {
  const urls = TEST_VIDEO_URLS.length >= 3 ? TEST_VIDEO_URLS : (TEST_VIDEO_URL ? [TEST_VIDEO_URL] : []);
  if (urls.length < 3 || urls.every(u => !u.includes('tiktok.com') && !u.includes('instagram.com'))) {
    log('Skip videos-and-trend: set TEST_VIDEO_URLS to at least 3 TikTok or Instagram URLs (comma-separated), and optionally TREND_NAME');
    return null;
  }
  log('Test POST /api/trend-spotter/external/videos-and-trend', { urlCount: urls.length, trendName: TREND_NAME, userId: USER_ID });
  const data = await fetchJson('POST', '/api/trend-spotter/external/videos-and-trend', {
    urls,
    trendName: TREND_NAME,
    userId: USER_ID
  });
  if (!data.success) throw new Error('Request failed: ' + JSON.stringify(data));
  if (data.existingTemplateId != null && !data.jobId) {
    log('Duplicate skipped (no new trend created)', { existingTemplateId: data.existingTemplateId, message: data.message });
    return { templateId: data.existingTemplateId, duplicateSkipped: true };
  }
  if (!data.jobId) throw new Error('Expected jobId or existingTemplateId: ' + JSON.stringify(data));
  log('Videos-and-trend started', { jobId: data.jobId, videoCount: data.videoCount, trendName: data.trendName });
  const result = await pollJobUntilDone(data.jobId, 'Videos-and-trend');
  if (!result.ok) throw new Error('Videos-and-trend failed: ' + result.error);
  if (result.job.duplicateSkipped) {
    log('Videos-and-trend completed (duplicate skipped)', { templateId: result.job.templateId, reason: result.job.duplicateReason, libraryVideoIds: result.job.libraryVideoIds });
  } else {
    log('Videos-and-trend completed', { templateId: result.job.templateId, libraryVideoIds: result.job.libraryVideoIds });
  }
  return result.job;
}

async function testCreateTrend() {
  if (TEST_VIDEO_IDS.length < 3) {
    log('Skip create-trend: set TEST_VIDEO_IDS=id1,id2,id3 (at least 3 library video IDs)');
    return null;
  }
  const trendName = TREND_NAME;
  log('Test POST /api/trend-spotter/external/trends', { videoIds: TEST_VIDEO_IDS, trendName, userId: USER_ID });
  const data = await fetchJson('POST', '/api/trend-spotter/external/trends', {
    videoIds: TEST_VIDEO_IDS,
    trendName,
    userId: USER_ID
  });
  if (!data.success) throw new Error('Request failed: ' + JSON.stringify(data));
  if (data.existingTemplateId != null && !data.jobId) {
    log('Duplicate skipped (no new trend created)', { existingTemplateId: data.existingTemplateId, message: data.message });
    return { templateId: data.existingTemplateId, duplicateSkipped: true };
  }
  if (!data.jobId) throw new Error('Expected jobId or existingTemplateId: ' + JSON.stringify(data));
  log('Create-trend started', { jobId: data.jobId, trendName: data.trendName });
  const result = await pollJobUntilDone(data.jobId, 'Create-trend');
  if (!result.ok) throw new Error('Create-trend failed: ' + result.error);
  log('Create-trend completed', { templateId: result.job.templateId });
  return result.job;
}

async function testJobStatusOnly() {
  log('No --add-videos or --create-trend; testing job status endpoint with a fake job ID (expect 404)');
  try {
    await fetchJson('GET', '/api/trend-spotter/jobs/fake_job_123');
    log('Unexpected: got 200 for fake job');
  } catch (e) {
    if (e.message.includes('404') || e.message.includes('not found')) {
      log('OK: GET /jobs/:jobId returns 404 for unknown job');
    } else {
      throw e;
    }
  }
}

async function main() {
  if (!API_KEY) {
    console.error('Set AUTO_TREND_SPOTTER_API_KEY in env (or .env). Generate one with: openssl rand -hex 32');
    process.exit(1);
  }
  if (!USER_ID && doAddVideos) {
    console.error('Set USER_ID (or AUTO_TREND_SPOTTER_DEFAULT_USER_ID) for --add-videos');
    process.exit(1);
  }
  if (!USER_ID && doCreateTrend) {
    console.error('Set USER_ID (or AUTO_TREND_SPOTTER_DEFAULT_USER_ID) for --create-trend');
    process.exit(1);
  }
  if (!USER_ID && doVideosAndTrend) {
    console.error('Set USER_ID (or AUTO_TREND_SPOTTER_DEFAULT_USER_ID) for --videos-and-trend');
    process.exit(1);
  }

  log('Base URL: ' + BASE_URL);
  log('User ID: ' + (USER_ID || '(default from env)'));

  try {
    if (doVideosAndTrend) {
      await testVideosAndTrend();
    } else if (doAddVideos) {
      await testAddVideos();
    } else if (doCreateTrend) {
      await testCreateTrend();
    } else {
      await testJobStatusOnly();
    }
    log('Done.');
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

main();
