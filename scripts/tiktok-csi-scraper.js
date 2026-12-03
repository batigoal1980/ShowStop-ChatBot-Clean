#!/usr/bin/env node
/**
 * TikTok CSI (Content Search Interface) Scraper
 * 
 * This script uses Playwright to scrape TikTok's CSI page (tiktok.com/csi)
 * by waiting for the React app to load and extracting content.
 * 
 * The CSI page is a client-side rendered React application, so we need to:
 * 1. Navigate to the page and wait for React to render
 * 2. Extract rendered content from the DOM
 * 3. Optionally intercept network requests to get API data
 * 
 * Prerequisites:
 *   npm install playwright
 *   npx playwright install chromium
 * 
 * Usage:
 *   node scripts/tiktok-csi-scraper.js [search-query] [--wait=N] [--save] [--intercept] [--email=EMAIL] [--password=PASSWORD]
 * 
 * Options:
 *   --wait=N      Wait N seconds for page to load (default: 10)
 *   --save        Save results to JSON file
 *   --intercept    Intercept and log network requests
 *   --url=URL     Custom URL to scrape (default: https://www.tiktok.com/csi)
 *   --email=EMAIL Email for login (or use TIKTOK_EMAIL env var)
 *   --password=PASSWORD Password for login (or use TIKTOK_PASSWORD env var)
 * 
 * Environment Variables:
 *   TIKTOK_EMAIL      Email for TikTok login
 *   TIKTOK_PASSWORD   Password for TikTok login
 * 
 * Examples:
 *   node scripts/tiktok-csi-scraper.js
 *   node scripts/tiktok-csi-scraper.js "fitness" --wait=15 --save
 *   node scripts/tiktok-csi-scraper.js --url="https://www.tiktok.com/csi" --intercept
 *   node scripts/tiktok-csi-scraper.js --email="user@example.com" --password="pass123"
 */

const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// Parse command line arguments
function parseArgs() {
  const args = {
    searchQuery: null,
    waitTime: 10,
    shouldSave: false,
    interceptNetwork: false,
    customUrl: null,
    email: null,
    password: null
  };

  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    
    if (arg.startsWith("--wait=")) {
      args.waitTime = parseInt(arg.split("=")[1], 10);
      if (isNaN(args.waitTime) || args.waitTime < 1) {
        console.error("❌ Invalid wait time. Must be a positive integer.");
        process.exit(1);
      }
    } else if (arg === "--save") {
      args.shouldSave = true;
    } else if (arg === "--intercept") {
      args.interceptNetwork = true;
    } else if (arg.startsWith("--url=")) {
      args.customUrl = arg.split("=")[1];
    } else if (arg.startsWith("--email=")) {
      args.email = arg.split("=")[1];
    } else if (arg.startsWith("--password=")) {
      args.password = arg.split("=")[1];
    } else if (!arg.startsWith("--")) {
      // First non-flag argument is the search query
      args.searchQuery = arg;
    }
  }

  return args;
}

(async () => {
  const { searchQuery, waitTime, shouldSave, interceptNetwork, customUrl, email, password } = parseArgs();
  
  // Use credentials from args, env vars, or defaults
  const loginEmail = email || process.env.TIKTOK_EMAIL;
  const loginPassword = password || process.env.TIKTOK_PASSWORD;
  
  // Note: For security, prefer using environment variables:
  // export TIKTOK_EMAIL="your-email@example.com"
  // export TIKTOK_PASSWORD="your-password"
  
  // Build URL
  let targetUrl = customUrl || "https://www.tiktok.com/csi";
  if (searchQuery) {
    targetUrl = `https://www.tiktok.com/search?q=${encodeURIComponent(searchQuery)}`;
  }
  
  console.log(`🔍 Scraping TikTok CSI page: ${targetUrl}`);
  if (loginEmail) {
    console.log(`🔐 Will attempt to login with: ${loginEmail}`);
  }
  console.log(`⏳ Waiting ${waitTime} seconds for page to load...`);
  if (interceptNetwork) {
    console.log(`📡 Intercepting network requests...`);
  }
  console.log("⏳ Launching browser...");

  // Launch browser - use headless: false if login is needed (for CAPTCHA solving)
  const needsLogin = loginEmail && loginPassword;
  // Check if we have a saved session state
  const statePath = path.join(__dirname, "tiktok_state.json");
  const hasSavedState = fs.existsSync(statePath);
  
  if (hasSavedState) {
    console.log("✅ Found saved session state, will use it for authentication");
    needsLogin = false; // Don't need to login if we have saved state
  } else if (needsLogin) {
    console.log("⚠️  No saved session found. To avoid CAPTCHA, run:");
    console.log("   node scripts/tiktok-login-and-save-state.js");
    console.log("   This will let you login once manually and save the session.");
    console.log("");
  }

  const browser = await chromium.launch({ 
    headless: !needsLogin, // Non-headless if login needed (for CAPTCHA)
  }).catch(async (error) => {
    if (error.message.includes('Executable doesn\'t exist') || error.message.includes('chromium_headless_shell')) {
      console.log("⚠️  Headless shell not available, trying regular Chromium...");
      return await chromium.launch({ 
        headless: !needsLogin,
        channel: 'chromium'
      });
    }
    throw error;
  });
  
  // Create context with saved state if available
  const context = await browser.newContext(
    hasSavedState ? { storageState: statePath } : {
      viewport: { width: 1920, height: 1080 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  );
  
  if (needsLogin) {
    console.log("👁️  Browser opened in visible mode (for CAPTCHA solving if needed)");
  }
  
  const page = await context.newPage();
  
  // Set viewport to desktop size
  await page.setViewportSize({ width: 1920, height: 1080 });

  // Intercept network requests if requested
  const networkRequests = [];
  if (interceptNetwork) {
    page.on('request', (request) => {
      const url = request.url();
      // Log API requests
      if (url.includes('/api/') || url.includes('/v1/') || url.includes('/v2/')) {
        networkRequests.push({
          url: url,
          method: request.method(),
          headers: request.headers(),
          postData: request.postData()
        });
        console.log(`📡 API Request: ${request.method()} ${url}`);
      }
    });

    page.on('response', async (response) => {
      const url = response.url();
      if (url.includes('/api/') || url.includes('/v1/') || url.includes('/v2/')) {
        try {
          const contentType = response.headers()['content-type'] || '';
          if (contentType.includes('application/json')) {
            const json = await response.json().catch(() => null);
            if (json) {
              console.log(`📥 API Response: ${url}`);
              console.log(`   Status: ${response.status()}`);
              console.log(`   Data keys: ${Object.keys(json).join(', ')}`);
            }
          }
        } catch (e) {
          // Ignore errors
        }
      }
    });
  }

  try {
    // First, navigate to TikTok homepage to check if we need to login
    console.log("🌐 Navigating to TikTok homepage...");
    await page.goto("https://www.tiktok.com", { 
      waitUntil: "domcontentloaded",
      timeout: 60000 
    });

    console.log("⏳ Waiting for page to fully load...");
    await page.waitForTimeout(5000); // Give more time for page to load

    // Check if we need to login (look for login button or sign in link)
    const needsLogin = await page.evaluate(() => {
      // Check for common login indicators using standard CSS selectors
      const loginButton = document.querySelector('[data-e2e="top-login-button"]') || 
                         document.querySelector('a[href*="/login"]') ||
                         document.querySelector('button[data-e2e="login-button"]');
      
      // Also check for text content (standard JavaScript)
      if (!loginButton) {
        const buttons = document.querySelectorAll('button, a');
        for (const btn of buttons) {
          const text = btn.textContent?.toLowerCase() || '';
          if (text.includes('log in') || text.includes('login') || text.includes('sign in')) {
            return true;
          }
        }
      }
      
      return !!loginButton;
    });

    if (needsLogin && loginEmail) {
      console.log("🔐 Login required. Attempting to login...");
      
      // Step 1: Click initial login button
      try {
        console.log("📝 Step 1: Clicking login button...");
        
        // First, try to find login button using Playwright locators (more reliable)
        const loginSelectors = [
          '[data-e2e="top-login-button"]',
          'a[href*="/login"]',
          'button[data-e2e="login-button"]',
          'button:has-text("Log in")',
          'a:has-text("Log in")',
          'button:has-text("Login")',
          'a:has-text("Login")'
        ];
        
        let loginClicked = false;
        for (const selector of loginSelectors) {
          try {
            // Use locator with timeout for better reliability
            const loginBtn = page.locator(selector).first();
            if (await loginBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
              await loginBtn.click();
              loginClicked = true;
              console.log(`✅ Step 1 complete: Clicked login button with selector: ${selector}`);
              await page.waitForTimeout(2000);
              break;
            }
          } catch (e) {
            // Try next selector
            continue;
          }
        }
        
        // If still not found, try finding by text content
        if (!loginClicked) {
          console.log("🔍 Trying to find login button by text content...");
          try {
            const loginByText = page.locator('button, a').filter({ hasText: /log in|login|sign in/i }).first();
            if (await loginByText.isVisible({ timeout: 2000 }).catch(() => false)) {
              await loginByText.click();
              loginClicked = true;
              console.log(`✅ Step 1 complete: Clicked login button by text content`);
              await page.waitForTimeout(2000);
            }
          } catch (e) {
            // Continue to fallback
          }
        }
        
        if (!loginClicked) {
          // Try navigating directly to login page
          console.log("⚠️  Could not find login button, navigating directly to login page...");
          try {
            await page.goto("https://www.tiktok.com/login", { 
              waitUntil: "domcontentloaded",
              timeout: 30000 
            });
            await page.waitForTimeout(3000);
          } catch (navError) {
            console.log("⚠️  Navigation to login page failed, trying alternative URL...");
            await page.goto("https://www.tiktok.com/login/phone-or-email/email", { 
              waitUntil: "domcontentloaded",
              timeout: 30000 
            });
            await page.waitForTimeout(3000);
          }
        }
        
        // Step 2: Click "Use phone / email / username" or "Use email or username" button on login options screen
        // Note: TikTok uses div elements with data-e2e="channel-item", not button elements
        console.log("📝 Step 2: Clicking 'Use phone / email / username' or 'Use email or username' button...");
        
        let useEmailClicked = false;
        
        // First, try to find by data-e2e="channel-item" and filter by text content
        try {
          // Get all channel-item elements and check their text content
          const channelItems = page.locator('[data-e2e="channel-item"]');
          const count = await channelItems.count();
          console.log(`📊 Found ${count} channel-item elements`);
          
          for (let i = 0; i < count; i++) {
            const item = channelItems.nth(i);
            const text = await item.textContent().catch(() => '');
            console.log(`  Channel item ${i}: "${text}"`);
            
            // Check if this item contains the text we're looking for
            if (text && (
              text.includes('Use email or username') ||
              text.includes('Use phone / email / username') ||
              text.includes('phone / email / username') ||
              text.includes('email / username')
            )) {
              if (await item.isVisible({ timeout: 2000 }).catch(() => false)) {
                await item.click();
                useEmailClicked = true;
                console.log(`✅ Step 2 complete: Clicked channel-item with text: "${text}"`);
                await page.waitForTimeout(2000);
                break;
              }
            }
          }
        } catch (e) {
          console.log(`⚠️  Error finding channel-item elements: ${e.message}`);
        }
        
        // Fallback: Try button selectors (in case TikTok changes structure)
        if (!useEmailClicked) {
          const useEmailButtonSelectors = [
            'button:has-text("Use email or username")',
            'button:has-text("Use phone / email / username")',
            '[data-e2e="web_login_useEmailUsername_btn"]',
            '[data-e2e*="useEmailUsername"]'
          ];
          
          for (const selector of useEmailButtonSelectors) {
            try {
              const useEmailBtn = page.locator(selector).first();
              if (await useEmailBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
                await useEmailBtn.click();
                useEmailClicked = true;
                console.log(`✅ Step 2 complete: Clicked with selector: ${selector}`);
                await page.waitForTimeout(2000);
                break;
              }
            } catch (e) {
              continue;
            }
          }
        }
        
        // Fallback: Try finding by text content in any clickable element
        if (!useEmailClicked) {
          try {
            const useEmailByText = page.locator('div, button, a').filter({ 
              hasText: /Use (email or username|phone\s*\/\s*email\s*\/\s*username)/i 
            }).first();
            if (await useEmailByText.isVisible({ timeout: 2000 }).catch(() => false)) {
              await useEmailByText.click();
              useEmailClicked = true;
              console.log(`✅ Step 2 complete: Clicked element by text match`);
              await page.waitForTimeout(2000);
            }
          } catch (e) {
            // Continue
          }
        }
        
        if (!useEmailClicked) {
          console.log("ℹ️  Step 2: 'Use phone / email / username' button not found, may already be on login form...");
        }
        
        // Step 3: Click "Log in with email or username" link to switch from phone to email login
        console.log("📝 Step 3: Clicking 'Log in with email or username' link...");
        
        // First check if we're already on email login form by looking for email input
        const alreadyOnEmailForm = await page.evaluate(() => {
          const emailInputs = document.querySelectorAll('input[type="email"], input[placeholder*="email" i], input[placeholder*="username" i]');
          const passwordInputs = document.querySelectorAll('input[type="password"]');
          return emailInputs.length > 0 && passwordInputs.length > 0;
        });
        
        if (alreadyOnEmailForm) {
          console.log("ℹ️  Step 3: Already on email login form, skipping switch...");
        } else {
          // We need to switch to email login
          const switchToEmailSelectors = [
            'a:has-text("Log in with email or username")', // Exact match first
            'a:has-text(/Log in with email or username/i)', // Case insensitive
            'a:has-text("Log in with email")',
            'a:has-text("email or username")',
            '[data-e2e="switch-to-email"]',
            'a[href*="email"]',
            'button:has-text("Log in with email")',
            'text="Log in with email or username"'
          ];
          
          let switchedToEmail = false;
          for (const selector of switchToEmailSelectors) {
            try {
              // Use locator for better text matching
              const switchLink = page.locator(selector).first();
              if (await switchLink.isVisible({ timeout: 3000 }).catch(() => false)) {
                await switchLink.click();
                switchedToEmail = true;
                console.log(`✅ Step 3 complete: Clicked 'Log in with email or username' with selector: ${selector}`);
                await page.waitForTimeout(3000); // Wait longer for form to switch
                break;
              }
            } catch (e) {
              // Try next selector
              continue;
            }
          }
          
          // Try finding by exact text content if selectors didn't work
          if (!switchedToEmail) {
            try {
              const switchByText = page.locator('a, button').filter({ hasText: 'Log in with email or username' }).first();
              if (await switchByText.isVisible({ timeout: 3000 }).catch(() => false)) {
                await switchByText.click();
                switchedToEmail = true;
                console.log(`✅ Step 3 complete: Clicked 'Log in with email or username' by exact text match`);
                await page.waitForTimeout(3000);
              } else {
                // Try regex match
                const switchByRegex = page.locator('a, button').filter({ hasText: /Log in with email.*username|email.*username/i }).first();
                if (await switchByRegex.isVisible({ timeout: 3000 }).catch(() => false)) {
                  await switchByRegex.click();
                  switchedToEmail = true;
                  console.log(`✅ Step 3 complete: Clicked 'Log in with email or username' by regex match`);
                  await page.waitForTimeout(3000);
                }
              }
            } catch (e) {
              // Continue
            }
          }
          
          if (!switchedToEmail) {
            console.log("⚠️  Step 3: Could not find 'Log in with email or username' link. May need manual intervention.");
            console.log("   Current URL:", page.url());
          }
        }
        
        // Wait for email login form to be ready
        console.log("⏳ Waiting for email login form to be ready...");
        await page.waitForTimeout(2000);
        
        // Debug: Output page HTML and input elements for troubleshooting
        console.log("🔍 Debugging: Checking page state...");
        const pageDebugInfo = await page.evaluate(() => {
          const inputs = Array.from(document.querySelectorAll('input'));
          const links = Array.from(document.querySelectorAll('a'));
          const buttons = Array.from(document.querySelectorAll('button'));
          
          return {
            url: window.location.href,
            title: document.title,
            inputCount: inputs.length,
            inputs: inputs.map(input => ({
              type: input.type,
              name: input.name,
              placeholder: input.placeholder,
              id: input.id,
              className: input.className,
              dataE2e: input.getAttribute('data-e2e'),
              visible: input.offsetParent !== null
            })),
            linksWithText: links
              .filter(link => {
                const text = link.textContent?.toLowerCase() || '';
                return text.includes('email') || text.includes('username') || text.includes('phone');
              })
              .map(link => ({
                text: link.textContent?.trim(),
                href: link.href,
                dataE2e: link.getAttribute('data-e2e')
              })),
            buttonsWithText: buttons
              .filter(btn => {
                const text = btn.textContent?.toLowerCase() || '';
                return text.includes('email') || text.includes('username') || text.includes('phone') || text.includes('login');
              })
              .map(btn => ({
                text: btn.textContent?.trim(),
                dataE2e: btn.getAttribute('data-e2e'),
                type: btn.type
              })),
            bodyHTML: document.body ? document.body.innerHTML.substring(0, 5000) : 'No body'
          };
        });
        
        console.log("📄 Page Debug Info:");
        console.log(`   URL: ${pageDebugInfo.url}`);
        console.log(`   Title: ${pageDebugInfo.title}`);
        console.log(`   Input fields found: ${pageDebugInfo.inputCount}`);
        if (pageDebugInfo.inputs.length > 0) {
          console.log("   Input fields:");
          pageDebugInfo.inputs.forEach((input, idx) => {
            console.log(`     [${idx}] type="${input.type}", placeholder="${input.placeholder}", name="${input.name}", data-e2e="${input.dataE2e}", visible=${input.visible}`);
          });
        }
        if (pageDebugInfo.linksWithText.length > 0) {
          console.log("   Links with email/username/phone text:");
          pageDebugInfo.linksWithText.forEach((link, idx) => {
            console.log(`     [${idx}] "${link.text}" (href: ${link.href}, data-e2e: ${link.dataE2e})`);
          });
        }
        if (pageDebugInfo.buttonsWithText.length > 0) {
          console.log("   Buttons with email/username/phone/login text:");
          pageDebugInfo.buttonsWithText.forEach((btn, idx) => {
            console.log(`     [${idx}] "${btn.text}" (data-e2e: ${btn.dataE2e}, type: ${btn.type})`);
          });
        }
        
        // Save HTML to file for inspection
        const htmlContent = await page.content();
        const debugHtmlFile = path.join(__dirname, `tiktok-login-debug-${Date.now()}.html`);
        fs.writeFileSync(debugHtmlFile, htmlContent);
        console.log(`💾 Saved page HTML to: ${debugHtmlFile}`);
        
        // Try to find email/username input (TikTok uses "Email or username" placeholder)
        const emailSelectors = [
          'input[placeholder="Email or username"]', // Exact match first
          'input[placeholder*="Email or username" i]', // Case insensitive partial match
          'input[placeholder*="email or username" i]',
          'input[placeholder*="email / username" i]',
          'input[placeholder*="phone / email / username" i]',
          'input[type="email"]',
          'input[type="text"]',
          'input[name="username"]',
          'input[name="email"]',
          'input[data-e2e="login-username-input"]',
          'input[data-e2e="login-phone-input"]'
        ];
        
        let emailFilled = false;
        for (const selector of emailSelectors) {
          try {
            // Wait for the input to be visible
            await page.waitForSelector(selector, { timeout: 3000 }).catch(() => null);
            const emailInput = await page.$(selector);
            if (emailInput) {
              // Clear any existing value first
              await emailInput.click({ clickCount: 3 }); // Triple click to select all
              await emailInput.fill(loginEmail);
              emailFilled = true;
              console.log(`✅ Filled email with selector: ${selector}`);
              break;
            }
          } catch (e) {
            // Try next selector
            continue;
          }
        }
        
        if (!emailFilled) {
          console.error("❌ Could not find email input field with any selector");
          console.error("   Please check the debug HTML file for the actual page structure");
          throw new Error("Could not find email input field");
        }
        
        await page.waitForTimeout(500);
        
        // Try to find password input
        const passwordSelectors = [
          'input[type="password"]',
          'input[name="password"]',
          'input[data-e2e="login-password-input"]',
          'input[placeholder*="password" i]'
        ];
        
        let passwordFilled = false;
        for (const selector of passwordSelectors) {
          try {
            // Wait for the input to be visible
            await page.waitForSelector(selector, { timeout: 3000 }).catch(() => null);
            const passwordInput = await page.$(selector);
            if (passwordInput) {
              await passwordInput.fill(loginPassword);
              passwordFilled = true;
              console.log(`✅ Filled password with selector: ${selector}`);
              break;
            }
          } catch (e) {
            // Try next selector
          }
        }
        
        if (!passwordFilled) {
          throw new Error("Could not find password input field");
        }
        
        await page.waitForTimeout(500);
        
        // Try to find and click submit button
        const submitSelectors = [
          'button[type="submit"]',
          'button[data-e2e="login-button"]',
          'button[data-e2e="login-submit-button"]',
          'button:has-text("Log in")',
          'button:has-text("Sign in")',
          'button:has-text("Log")'
        ];
        
        let submitted = false;
        for (const selector of submitSelectors) {
          try {
            // Use page.locator for better selector support
            const submitBtn = page.locator(selector).first();
            if (await submitBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
              await submitBtn.click();
              submitted = true;
              console.log(`✅ Clicked submit button with selector: ${selector}`);
              break;
            }
          } catch (e) {
            // Try next selector
          }
        }
        
        if (!submitted) {
          // Try pressing Enter on the password field
          console.log("⚠️  Could not find submit button, trying Enter key...");
          await page.keyboard.press('Enter');
        }
        
        // Check for CAPTCHA before waiting for login
        console.log("🔍 Checking for CAPTCHA...");
        const hasCaptcha = await page.evaluate(() => {
          // Look for common CAPTCHA indicators
          const captchaSelectors = [
            'iframe[src*="captcha"]',
            'iframe[src*="recaptcha"]',
            'iframe[src*="hcaptcha"]',
            'div[class*="captcha"]',
            'div[id*="captcha"]',
            '[data-e2e*="captcha"]',
            'canvas[id*="captcha"]'
          ];
          
          for (const selector of captchaSelectors) {
            const elements = document.querySelectorAll(selector);
            if (elements.length > 0) {
              // Check if visible
              for (const el of elements) {
                const style = window.getComputedStyle(el);
                if (style.display !== 'none' && style.visibility !== 'hidden') {
                  return true;
                }
              }
            }
          }
          
          // Check for CAPTCHA text
          const bodyText = document.body.textContent || '';
          if (/captcha|verify.*human|prove.*robot/i.test(bodyText)) {
            return true;
          }
          
          return false;
        });
        
        if (hasCaptcha) {
          console.log("⚠️  CAPTCHA detected!");
          console.log("   Please solve the CAPTCHA in the browser window.");
          console.log("   Waiting for you to complete the CAPTCHA...");
          console.log("   (The script will continue once you solve it and login succeeds)");
          
          // Wait for either:
          // 1. Navigation away from login page (success)
          // 2. Timeout after 5 minutes (user should solve CAPTCHA by then)
          try {
            await page.waitForURL(url => !url.includes('/login'), { 
              timeout: 300000, // 5 minutes
              waitUntil: 'domcontentloaded'
            });
            const currentUrl = page.url();
            console.log("✅ CAPTCHA solved and login successful! Redirected to:", currentUrl);
          } catch (navError) {
            console.log("⚠️  Still on login page after 5 minutes.");
            console.log("   Did you solve the CAPTCHA?");
          }
        } else {
          // No CAPTCHA, proceed with normal login wait
          console.log("⏳ No CAPTCHA detected. Waiting for login to complete...");
          
          // Wait for navigation away from login page, or timeout after 15 seconds
          try {
            await page.waitForURL(url => !url.includes('/login'), { 
              timeout: 15000,
              waitUntil: 'domcontentloaded'
            });
            const currentUrl = page.url();
            console.log("✅ Login successful! Redirected to:", currentUrl);
          } catch (navError) {
            // Still on login page - check for error messages
            console.log("⚠️  Still on login page after 15 seconds. Checking for errors...");
          
          // Check for common error messages
          const errorMessages = await page.evaluate(() => {
            const errors = [];
            
            // Look for visible error elements
            const errorSelectors = [
              '[role="alert"]',
              '[data-e2e*="error"]',
              'div[class*="error"]',
              'span[class*="error"]',
              'p[class*="error"]',
              '.error-message',
              '[class*="Error"]'
            ];
            
            for (const selector of errorSelectors) {
              try {
                const elements = document.querySelectorAll(selector);
                elements.forEach(el => {
                  // Check if element is visible
                  const style = window.getComputedStyle(el);
                  if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
                    const text = el.textContent?.trim();
                    if (text && text.length > 0 && text.length < 200) {
                      errors.push(text);
                    }
                  }
                });
              } catch (e) {
                // Continue
              }
            }
            
            // Look for common error text patterns in visible text
            const walker = document.createTreeWalker(
              document.body,
              NodeFilter.SHOW_TEXT,
              null,
              false
            );
            
            const errorPatterns = [
              /incorrect account or password/i,
              /incorrect password/i,
              /wrong password/i,
              /invalid.*credentials/i,
              /login.*failed/i,
              /couldn.*log in/i
            ];
            
            let node;
            while (node = walker.nextNode()) {
              const text = node.textContent?.trim();
              if (text && text.length > 0 && text.length < 200) {
                // Check if parent is visible
                const parent = node.parentElement;
                if (parent) {
                  const style = window.getComputedStyle(parent);
                  if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
                    for (const pattern of errorPatterns) {
                      if (pattern.test(text)) {
                        errors.push(text);
                        break;
                      }
                    }
                  }
                }
              }
            }
            
            return [...new Set(errors)]; // Remove duplicates
          });
          
          if (errorMessages.length > 0) {
            console.log("❌ Login errors detected:");
            errorMessages.forEach(msg => console.log(`   - ${msg}`));
          } else {
            console.log("   No obvious error messages found. May require CAPTCHA or 2FA.");
          }
          
          // Save page for debugging
          if (shouldSave) {
            const debugHtmlPath = path.join(__dirname, `tiktok-login-failed-${Date.now()}.html`);
            await fs.promises.writeFile(debugHtmlPath, await page.content());
            console.log(`📄 Saved failed login page HTML to: ${debugHtmlPath}`);
          }
          
          console.log("   Continuing anyway...");
          }
        }
        
      } catch (loginError) {
        console.error("❌ Error during login:", loginError.message);
        console.log("⚠️  Continuing without login...");
      }
    } else if (needsLogin && !loginEmail) {
      console.log("⚠️  Login required but no credentials provided. Continuing without login...");
    } else {
      console.log("✅ Already logged in or login not required");
    }

    // Now navigate to the target page
    console.log(`🌐 Navigating to target page: ${targetUrl}`);
    
    // Set up response interception to capture JSON API responses
    const apiResponses = [];
    if (interceptNetwork) {
      page.on("response", async (response) => {
        const url = response.url();
        const contentType = (response.headers()["content-type"] || "").toLowerCase();
        
        if (contentType.includes("application/json") && url.includes("tiktok.com")) {
          try {
            const json = await response.json();
            apiResponses.push({
              url,
              status: response.status(),
              data: json
            });
            console.log(`📡 API Response: ${url} (${response.status()}) - keys: ${Object.keys(json).join(", ")}`);
          } catch (e) {
            // Not JSON or couldn't parse
          }
        }
      });
    }
    
    await page.goto(targetUrl, { 
      waitUntil: "domcontentloaded",
      timeout: 60000 
    });

    // Wait for React app to load
    console.log("⏳ Waiting for React app to initialize...");
    await page.waitForTimeout(waitTime * 1000);

    // Wait for the main app container
    try {
      await page.waitForSelector('#app', { timeout: 10000 });
      console.log("✅ App container found");
    } catch (e) {
      console.log("⚠️  App container not found, continuing anyway...");
    }

    // Wait additional time for content to render
    console.log(`⏳ Waiting ${waitTime} seconds for content to render...`);
    await page.waitForTimeout(waitTime * 1000);

    // Extract page content
    console.log("📄 Extracting page content...");
    const pageData = await page.evaluate(() => {
      const data = {
        title: document.title,
        url: window.location.href,
        html: document.documentElement.outerHTML,
        textContent: document.body ? document.body.innerText : '',
        scripts: [],
        stylesheets: [],
        metaTags: {},
        appContent: null
      };

      // Extract scripts
      const scripts = document.querySelectorAll('script');
      scripts.forEach((script, index) => {
        data.scripts.push({
          index: index,
          src: script.src || null,
          type: script.type || 'text/javascript',
          hasContent: script.textContent.length > 0,
          contentLength: script.textContent.length
        });
      });

      // Extract stylesheets
      const stylesheets = document.querySelectorAll('link[rel="stylesheet"]');
      stylesheets.forEach((link, index) => {
        data.stylesheets.push({
          index: index,
          href: link.href
        });
      });

      // Extract meta tags
      const metaTags = document.querySelectorAll('meta');
      metaTags.forEach((meta) => {
        const name = meta.getAttribute('name') || meta.getAttribute('property') || meta.getAttribute('http-equiv');
        if (name) {
          data.metaTags[name] = meta.getAttribute('content');
        }
      });

      // Try to extract React app content
      const appElement = document.getElementById('app');
      if (appElement) {
        data.appContent = {
          innerHTML: appElement.innerHTML,
          textContent: appElement.innerText,
          childCount: appElement.children.length,
          hasReactRoot: appElement.hasAttribute('data-csr') || appElement.hasAttribute('data-reactroot')
        };
      }

      // Try to find video elements or search results
      const videoElements = document.querySelectorAll('video, [data-e2e*="video"], [class*="video"]');
      data.videoElements = videoElements.length;

      // Try to find search result containers
      const resultContainers = document.querySelectorAll('[data-e2e*="search"], [class*="search-result"], [class*="item-container"]');
      data.resultContainers = resultContainers.length;

      return data;
    });

    // Extract network data if intercepted
    if (interceptNetwork && networkRequests.length > 0) {
      pageData.networkRequests = networkRequests;
    }

    // Display summary
    console.log("\n📊 Page Data Summary:");
    console.log(`   Title: ${pageData.title}`);
    console.log(`   URL: ${pageData.url}`);
    console.log(`   Scripts: ${pageData.scripts.length}`);
    console.log(`   Stylesheets: ${pageData.stylesheets.length}`);
    console.log(`   App Content: ${pageData.appContent ? 'Found' : 'Not found'}`);
    if (pageData.appContent) {
      console.log(`   App Children: ${pageData.appContent.childCount}`);
      console.log(`   App Text Length: ${pageData.appContent.textContent.length} chars`);
    }
    console.log(`   Video Elements: ${pageData.videoElements}`);
    console.log(`   Result Containers: ${pageData.resultContainers}`);
    if (interceptNetwork) {
      console.log(`   Network Requests: ${networkRequests.length}`);
    }

    // Save to file if requested
    if (shouldSave) {
      const timestamp = Date.now();
      const filename = `tiktok-csi-${timestamp}.json`;
      const filepath = path.join(__dirname, filename);
      
      // Don't save full HTML in JSON (too large), save separately
      const htmlFilename = `tiktok-csi-${timestamp}.html`;
      const htmlFilepath = path.join(__dirname, htmlFilename);
      
      fs.writeFileSync(htmlFilepath, pageData.html);
      console.log(`💾 Saved HTML to: ${htmlFilename}`);
      
      // Save metadata without full HTML
      const metadata = { ...pageData };
      delete metadata.html; // Remove HTML from JSON
      
      // Add API responses if intercepted
      if (interceptNetwork && apiResponses.length > 0) {
        metadata.apiResponses = apiResponses;
        console.log(`📡 Captured ${apiResponses.length} API responses`);
      }
      metadata.htmlFile = htmlFilename;
      
      fs.writeFileSync(filepath, JSON.stringify(metadata, null, 2));
      console.log(`💾 Saved metadata to: ${filename}`);
    }

    // Output JSON to stdout for piping
    const output = { ...pageData };
    delete output.html; // Don't output full HTML to stdout
    console.log("\n✅ Search results:");
    console.log(JSON.stringify(output, null, 2));

    await browser.close();
    process.exit(0);

  } catch (error) {
    console.error("❌ Error scraping page:", error);
    await browser.close();
    process.exit(1);
  }
})();
