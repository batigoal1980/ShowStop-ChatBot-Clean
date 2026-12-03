#!/usr/bin/env node
/**
 * TikTok Login and Save State
 * 
 * This script opens a browser window for you to manually log in to TikTok,
 * then saves the session state (cookies, localStorage, etc.) for reuse.
 * 
 * Usage:
 *   node scripts/tiktok-login-and-save-state.js
 * 
 * After running, you'll have a tiktok_state.json file that can be reused
 * for automated scraping without needing to log in again.
 */

const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

(async () => {
  console.log("🚀 Starting TikTok login session saver...");
  console.log("📝 This will open a browser window for you to log in manually.");
  console.log("");

  const browser = await chromium.launch({ 
    headless: false, // Must be visible so you can login
    channel: 'chromium'
  }).catch(async (error) => {
    if (error.message.includes('Executable doesn\'t exist') || error.message.includes('chromium_headless_shell')) {
      console.log("⚠️  Chromium not found, trying default...");
      return await chromium.launch({ headless: false });
    }
    throw error;
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  
  const page = await context.newPage();

  console.log("🌐 Navigating to TikTok...");
  await page.goto("https://www.tiktok.com/login", { 
    waitUntil: "domcontentloaded",
    timeout: 60000 
  });

  console.log("");
  console.log("=".repeat(60));
  console.log("👤 Please log in manually in the opened browser window.");
  console.log("   After you're fully logged in (you should see your feed),");
  console.log("   come back here and press Enter to save the session.");
  console.log("=".repeat(60));
  console.log("");

  // Wait for user to press Enter
  process.stdin.setEncoding("utf8");
  await new Promise((resolve) => {
    process.stdin.once("data", () => {
      resolve();
    });
  });

  // Verify we're logged in by checking URL or page content
  const currentUrl = page.url();
  console.log(`📍 Current URL: ${currentUrl}`);
  
  if (currentUrl.includes('/login')) {
    console.log("⚠️  Warning: Still on login page. Are you sure you're logged in?");
    console.log("   Continuing anyway...");
  } else {
    console.log("✅ Appears to be logged in!");
  }

  // Save the session state
  const statePath = path.join(__dirname, "tiktok_state.json");
  await context.storageState({ path: statePath });

  await browser.close();
  
  console.log("");
  console.log("✅ Session saved to:", statePath);
  console.log("   You can now use this session for automated scraping!");
  console.log("");
  console.log("   Next steps:");
  console.log("   - Run: node scripts/tiktok-csi-scraper.js --wait=15 --save");
  console.log("   - The scraper will automatically use the saved session");
})();
