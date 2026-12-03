#!/usr/bin/env node
/**
 * TikTok Search API Scraper
 * 
 * This script uses Playwright to scrape TikTok's search API by:
 * 1. Launching a browser and navigating to TikTok
 * 2. Using page.evaluate to make authenticated fetch requests
 * 3. Extracting search results data
 * 
 * Endpoints:
 *   - /full/ endpoint: Returns actual video search results in 'data' array
 *   - /preview/ endpoint: Returns autocomplete suggestions in 'sug_list' array (limited to ~12)
 * 
 * Prerequisites:
 *   npm install playwright
 *   npx playwright install chromium
 * 
 * Usage:
 *   node scripts/tiktok-search-scraper.js [keyword] [--count=N] [--preview] [--save]
 * 
 * Options:
 *   --count=N    Number of results to return (default: all)
 *   --preview    Use preview endpoint (autocomplete suggestions) instead of full search
 *   --save       Save results to JSON file
 * 
 * Examples:
 *   node scripts/tiktok-search-scraper.js "trending"
 *   node scripts/tiktok-search-scraper.js "fitness" --count=10
 *   node scripts/tiktok-search-scraper.js "fitness" --count=20 --save
 */

const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// Parse command line arguments
function parseArgs() {
  const args = {
    keyword: "a",
    count: null,
    usePreview: false,
    shouldSave: false
  };

  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    
    if (arg.startsWith("--count=")) {
      args.count = parseInt(arg.split("=")[1], 10);
      if (isNaN(args.count) || args.count < 1) {
        console.error("❌ Invalid count value. Must be a positive integer.");
        process.exit(1);
      }
    } else if (arg === "--preview") {
      args.usePreview = true;
    } else if (arg === "--save") {
      args.shouldSave = true;
    } else if (!arg.startsWith("--")) {
      // First non-flag argument is the keyword
      args.keyword = arg;
    }
  }

  return args;
}

(async () => {
  const { keyword, count, usePreview, shouldSave } = parseArgs();
  
  console.log(`🔍 Scraping TikTok search for keyword: "${keyword}"`);
  if (usePreview) {
    console.log(`📝 Using preview endpoint (autocomplete suggestions)`);
  } else {
    console.log(`🎬 Using full endpoint (video search results)`);
  }
  if (count) {
    console.log(`📊 Limiting results to: ${count}`);
  }
  console.log("⏳ Launching browser...");

  const browser = await chromium.launch({ 
    headless: true,
    // Optional: Add proxy or other browser options here
    // proxy: { server: 'http://proxy:port' }
  }).catch(async (error) => {
    // If headless shell fails, try regular chromium
    if (error.message.includes('Executable doesn\'t exist') || error.message.includes('chromium_headless_shell')) {
      console.log("⚠️  Headless shell not available, trying regular Chromium...");
      return await chromium.launch({ 
        headless: true,
        channel: 'chromium' // Try to use system chromium if available
      });
    }
    throw error;
  });
  
  const page = await browser.newPage();

  try {
    // Navigate to TikTok to establish session/cookies
    console.log("🌐 Navigating to TikTok...");
    try {
      await page.goto("https://www.tiktok.com", { 
        waitUntil: "domcontentloaded", // Changed from networkidle to be more lenient
        timeout: 30000 
      });
    } catch (navError) {
      console.error("⚠️  Navigation warning:", navError.message);
      // Try to continue anyway - sometimes navigation partially succeeds
      await page.waitForTimeout(2000);
    }

    // Wait a bit for any authentication/cookie setup
    await page.waitForTimeout(2000);

    console.log("📡 Making API request...");
    
    // Use page.evaluate to make the fetch request with browser context
    // Note: page.evaluate only accepts one argument, so we wrap parameters in an object
    const data = await page.evaluate(async ({ searchKeyword, resultCount, usePreviewEndpoint }) => {
      try {
        let url;
        let usedPreview = usePreviewEndpoint;
        
        if (usePreviewEndpoint) {
          // Use preview endpoint for autocomplete suggestions
          // Try different parameters to get more results
          url = `https://www.tiktok.com/api/search/general/preview/?keyword=${encodeURIComponent(searchKeyword)}&aid=1988`;
          
          // Try to increase limit with different parameter names
          if (resultCount) {
            // Try multiple parameter variations
            url += `&count=${resultCount}`;
            url += `&limit=${resultCount}`;
            url += `&size=${resultCount}`;
            url += `&max_count=${resultCount}`;
          }
        } else {
          // Use full endpoint for video search results
          url = `https://www.tiktok.com/api/search/general/full/?keyword=${encodeURIComponent(searchKeyword)}&aid=1988`;
          if (resultCount) {
            url += `&count=${resultCount}`;
          }
        }
        
        let res = await fetch(url, {
          credentials: "include",
          headers: {
            "Accept": "application/json",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.tiktok.com/",
          }
        });
        
        // If full endpoint fails and we weren't using preview, fall back to preview
        if (!usePreviewEndpoint && (!res.ok || res.status === 404)) {
          usedPreview = true;
          url = `https://www.tiktok.com/api/search/general/preview/?keyword=${encodeURIComponent(searchKeyword)}&aid=1988`;
          if (resultCount) {
            // Try multiple parameter variations for preview endpoint
            url += `&count=${resultCount}`;
            url += `&limit=${resultCount}`;
            url += `&size=${resultCount}`;
            url += `&max_count=${resultCount}`;
          }
          res = await fetch(url, {
            credentials: "include",
            headers: {
              "Accept": "application/json",
              "Accept-Language": "en-US,en;q=0.9",
              "Referer": "https://www.tiktok.com/",
            }
          });
        }
        
        if (!res.ok) {
          throw new Error(`API request failed: ${res.status} ${res.statusText}`);
        }
        
        const jsonData = await res.json();
        
        // Return data with endpoint info for debugging
        return {
          ...jsonData,
          _endpoint_used: usedPreview ? 'preview' : 'full',
          _requested_count: resultCount
        };
      } catch (error) {
        return { error: error.message, stack: error.stack };
      }
    }, { searchKeyword: keyword, resultCount: count, usePreviewEndpoint: usePreview });

    // Check for errors in response
    if (data.error) {
      // Output error as JSON so the route can parse it
      console.error("❌ API Error:", data.error);
      console.log("\n✅ Search results:");
      console.log(JSON.stringify({ 
        error: data.error, 
        stack: data.stack,
        success: false 
      }, null, 2));
      process.exit(1);
    }

    // Extract endpoint info if present
    const endpointUsed = data._endpoint_used;
    const requestedCount = data._requested_count;
    const cleanData = { ...data };
    delete cleanData._endpoint_used;
    delete cleanData._requested_count;

    if (endpointUsed) {
      console.log(`   Endpoint used: ${endpointUsed}`);
      if (endpointUsed === 'preview') {
        const resultCount = cleanData.sug_list ? cleanData.sug_list.length : 0;
        console.log(`   ⚠️  Preview endpoint returned ${resultCount} results (hard limit ~12-13)`);
        if (count && resultCount < count) {
          console.log(`   💡 Preview endpoint has a hard limit. Try using full endpoint (without --preview) for more results.`);
        }
      }
    }

    // Limit results if count is specified and API didn't limit it
    let results = cleanData;
    if (count) {
      // Try to limit common result structures
      // Full endpoint returns video results in 'data' array
      if (cleanData.data && Array.isArray(cleanData.data)) {
        const originalCount = cleanData.data.length;
        results = { ...cleanData, data: cleanData.data.slice(0, count) };
        if (originalCount < count) {
          console.log(`\n📊 API returned ${originalCount} items (requested ${count}). All items included.`);
        } else {
          console.log(`\n📊 Limited to ${results.data.length} items (from ${originalCount} total)`);
        }
      } else if (cleanData.sug_list && Array.isArray(cleanData.sug_list)) {
        // Preview endpoint returns autocomplete suggestions in 'sug_list' array
        const originalCount = cleanData.sug_list.length;
        results = { ...cleanData, sug_list: cleanData.sug_list.slice(0, count) };
        if (originalCount < count) {
          console.log(`\n📊 API returned ${originalCount} items (requested ${count}). All items included.`);
        } else {
          console.log(`\n📊 Limited to ${results.sug_list.length} items (from ${originalCount} total)`);
        }
      } else if (cleanData.itemList && Array.isArray(cleanData.itemList)) {
        const originalCount = cleanData.itemList.length;
        results = { ...cleanData, itemList: cleanData.itemList.slice(0, count) };
        if (originalCount < count) {
          console.log(`\n📊 API returned ${originalCount} items (requested ${count}). All items included.`);
        } else {
          console.log(`\n📊 Limited to ${results.itemList.length} items (from ${originalCount} total)`);
        }
      } else if (cleanData.items && Array.isArray(cleanData.items)) {
        const originalCount = cleanData.items.length;
        results = { ...cleanData, items: cleanData.items.slice(0, count) };
        if (originalCount < count) {
          console.log(`\n📊 API returned ${originalCount} items (requested ${count}). All items included.`);
        } else {
          console.log(`\n📊 Limited to ${results.items.length} items (from ${originalCount} total)`);
        }
      } else if (Array.isArray(cleanData)) {
        const originalCount = cleanData.length;
        results = cleanData.slice(0, count);
        if (originalCount < count) {
          console.log(`\n📊 API returned ${originalCount} items (requested ${count}). All items included.`);
        } else {
          console.log(`\n📊 Limited to ${results.length} items (from ${originalCount} total)`);
        }
      } else {
        // If we can't find an array, just use the data as-is
        console.log(`\n⚠️  Could not identify result array structure. Returning full response.`);
        console.log(`   Available keys: ${Object.keys(cleanData).join(', ')}`);
        results = cleanData;
      }
    }

    // Output the results
    console.log("\n✅ Search results:");
    console.log(JSON.stringify(results, null, 2));

    // Optional: Save to file
    if (shouldSave) {
      const filename = `tiktok-search-${keyword.replace(/[^a-z0-9]/gi, '_')}-${Date.now()}.json`;
      const filepath = path.join(__dirname, filename);
      fs.writeFileSync(filepath, JSON.stringify(results, null, 2));
      console.log(`\n💾 Results saved to: ${filepath}`);
    }

  } catch (error) {
    // Output error as JSON so the route can parse it
    console.error("❌ Error:", error.message);
    console.error(error.stack);
    console.log("\n✅ Search results:");
    console.log(JSON.stringify({ 
      error: error.message, 
      stack: error.stack,
      success: false 
    }, null, 2));
    process.exit(1);
  } finally {
    await browser.close();
    console.log("\n🔒 Browser closed");
  }
})();
