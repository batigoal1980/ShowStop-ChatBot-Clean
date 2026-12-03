#!/usr/bin/env node
/**
 * Asset Analysis Asset Labeling - Cron Job Version
 * 
 * This script processes Asset Analysis assets and stores results in the database.
 * It only processes assets that haven't been analyzed yet (checks t_asset_analysis table).
 * Designed to run as a daily cron job at midnight PST.
 */

const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
require('dotenv').config();

// Database connection with better timeout and connection settings
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
  connectionTimeoutMillis: 10000, // Return an error after 10 seconds if connection could not be established
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000 // Send keep-alive messages every 10 seconds
  // Note: statement_timeout is set per-query in getNewAssets() function
});

// Handle pool errors
pool.on('error', (err, client) => {
  console.error('⚠️  Unexpected database pool error:', err.message);
  // Don't exit - let the retry logic handle it
});

/**
 * Execute query with retry logic
 */
async function queryWithRetry(queryText, params, maxRetries = 3) {
  let lastError;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Use pool.query which handles connection management automatically
      const result = await pool.query(queryText, params);
      return result;
    } catch (error) {
      lastError = error;
      const isConnectionError = error.message.includes('Connection terminated') || 
                                error.message.includes('connection') ||
                                error.message.includes('ECONNRESET') ||
                                error.message.includes('ETIMEDOUT') ||
                                error.message.includes('Client has encountered a connection error');
      
      if (isConnectionError && attempt < maxRetries) {
        const waitTime = Math.min(1000 * Math.pow(2, attempt), 10000); // Exponential backoff, max 10s
        console.warn(`  ⚠️  Database connection error (attempt ${attempt}/${maxRetries}), retrying in ${waitTime/1000}s...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
        
        // Try to test connection by running a simple query
        try {
          await pool.query('SELECT 1');
        } catch (reconnectError) {
          // Ignore reconnect test errors, will retry on next iteration
        }
        continue;
      }
      
      throw error;
    }
  }
  
  throw lastError;
}

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Get account ID from command line argument or environment variable, fallback to default
const ACCOUNT_ID = process.argv[2] || process.env.ACCOUNT_ID || 'act_1000000000000001';
const DAYS_BACK = parseInt(process.argv[3]) || parseInt(process.env.DAYS_BACK) || 7; // Look for new assets from last 7 days

// Create temp directory for downloads
const TEMP_DIR = path.join(__dirname, 'temp_assets');
fs.ensureDirSync(TEMP_DIR);

// Detailed prompt for Gemini (same as original)
const ANALYSIS_PROMPT = `Your Role: You are an expert ad analyst. Your task is to provide a detailed, factual, and objective breakdown of a provided media asset (image or video).

Core Directive: Your analysis must be strictly factual and descriptive. Do not provide any interpretation, narrative, or subjective commentary. Only describe what is literally visible, audible, or written in the asset.

Crucial Rules (Non-Negotiable):

NO interpretation: Do not use words like "authentic," "engaging," "creating a sense of," or "appealing."

NO value judgments: Do not comment on quality, such as "professional lighting," "nice framing," or "effective design."

NO inferred intent: Do not assume the reason for an action, such as "he shows the product to promote durability."

NO emotion labels: Do not describe a person's mood unless they explicitly state it (e.g., "I'm so excited").

NO storytelling assumptions: Do not create a narrative, such as "he prepares to work on his truck."

Output Format: Your final output must follow these four sections exactly.

SECTION 1 — VISUAL DESCRIPTION

Provide a detailed breakdown of all visual elements.

For Videos: Describe the ad scene-by-scene, with timestamps if possible.

For Static Images: Describe the key components and layers of the image composition.

For each scene or component, describe the following in depth:

Main Subject(s): Identify the primary person, object, or focus.

For People: Describe what part of them is visible (full body, waist-up, hands), their observable demographic (age range, gender), and their clothing/accessories in detail.

For Objects: Describe the product's color, size, material, and how it is presented or used.

Action: Describe exactly what the main subject is doing (e.g., "The person is lifting a tire," "The jacket is laying flat and static").

Setting: Describe the environment, including lighting conditions (e.g., "brightly lit garage"), background objects ("red toolbox," "vintage photograph"), and any other relevant activity.

Graphics/Overlays: Identify any non-text graphic elements, such as borders, photo-in-photo effects, split screens, logos, or user interface elements (e.g., "a thin white vertical line," "a dark gray rectangular overlay").

Camera Angle & Shot Style: Describe the visual style. Include camera angle (eye-level, low-angle, top-down), shot type (close-up, medium shot, full-body shot), and movement or style (static, handheld, shaky, social-media style, studio product shot).

SECTION 2 — TEXT OVERLAY DESCRIPTION

Document all on-screen text exactly as it appears. For each distinct text element, provide the following details:

For Videos: Describe the text overlay scene-by-scene, with timestamps if possible.

For each scene or component, describe the following in depth:

Direct Transcript: Write the exact text, including capitalization, punctuation, and any emojis.

Font Description: Identify the font style (e.g., serif, sans-serif, slab-serif, script) and weight (e.g., bold, light).

Case Formatting: Specify the text case (e.g., ALL CAPS, Title Case, Sentence case).

Location on Screen: Describe its position (e.g., "centered," "lower-third," "top-left corner").

Size: Estimate its size relative to the screen (e.g., "occupies ~15% of screen height").

Color Details: List the text color, stroke (outline) color, and the color of any background shape it sits on.

Text Animation (for video): Describe how the text appears and disappears (e.g., "fades in and out," "slides in from the left"). If a static image, state "None."

SECTION 3 — AUDIO DESCRIPTION

Analyze all audible components. If the asset is a static image, state: "This is a static image and has no audio components."

For Videos: Describe the audio scene-by-scene, with timestamps if possible.

For each scene or component, describe the following in depth:

Featured Sound: Identify the primary audio (e.g., voiceover, prominent music melody).

Background Sound: Describe any ambient sound from the environment or less prominent background music.

Sound Effects: List any non-continuous noises (e.g., pops, clicks, dings, whooshes).

Voiceover Analysis:

Transcript: Provide a verbatim transcript of all spoken words.

Voice Characteristics: Describe the speaker's age range (e.g., Adult, Child), gender (Male, Female), tenor (e.g., baritone, soprano), tone (e.g., monotone, high-pitched), and pace (e.g., slow, moderate, fast).

Music Analysis:

Lyrics: State "Lyrics" or "No Lyrics."

Trending Status: Note if the sound is a known trending audio from a social media platform or if it is generic commercial/stock music.

Genre: Select all applicable genres from the following list: Pop, Rock, Hip-Hop, R&B, Electronic, Indie, Folk, Classical, Jazz, Instrumental.

SECTION 4 — MOST DISTINCT OR UNUSUAL THING ABOUT THE AD

Identify the single most memorable or unique factual element of the advertisement. This should be the primary thing you would use to describe the ad to someone so they could recognize it.

Focus on objective facts, not subjective feelings.

Examples: "A man is wearing a wig and pretending to be a female customer," "The ad shows three legs wearing three different colors of the same pants simultaneously," "The entire ad is filmed from the perspective of an object on a table," "A strong visual contrast between a modern color product and a vintage black-and-white background."`;

/**
 * Download file from URL to temp directory
 */
async function downloadFile(url, filePath) {
  try {
    const response = await axios({
      url,
      method: 'GET',
      responseType: 'stream',
      timeout: 60000 // 60 second timeout
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
  } catch (error) {
    console.error(`Error downloading file from ${url}:`, error.message);
    throw error;
  }
}

/**
 * Analyze asset with Gemini 2.5 Flash
 */
async function analyzeAssetWithGemini(filePath, mediaType) {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    
    // Check file size (Gemini has limits: 20MB for images, 2GB for videos)
    const stats = await fs.stat(filePath);
    const fileSizeMB = stats.size / (1024 * 1024);
    
    if (mediaType === 'Image' && fileSizeMB > 20) {
      throw new Error(`Image file too large: ${fileSizeMB.toFixed(2)}MB (max 20MB)`);
    }
    if (mediaType === 'Video' && fileSizeMB > 2000) {
      throw new Error(`Video file too large: ${fileSizeMB.toFixed(2)}MB (max 2GB)`);
    }
    
    // Read file as base64
    const fileData = await fs.readFile(filePath);
    const base64Data = fileData.toString('base64');
    
    // Determine MIME type
    const mimeType = mediaType === 'Video' 
      ? 'video/mp4' 
      : filePath.endsWith('.png') ? 'image/png' 
      : filePath.endsWith('.jpg') || filePath.endsWith('.jpeg') ? 'image/jpeg'
      : filePath.endsWith('.gif') ? 'image/gif'
      : filePath.endsWith('.webp') ? 'image/webp'
      : 'image/jpeg'; // default
    
    // Create file part for Gemini using the Part interface
    const filePart = {
      inlineData: {
        data: base64Data,
        mimeType: mimeType
      }
    };

    // Call Gemini API
    console.log(`    📤 Sending ${mediaType.toLowerCase()} to Gemini (${fileSizeMB.toFixed(2)}MB)...`);
    const result = await model.generateContent([filePart, ANALYSIS_PROMPT]);
    const response = await result.response;
    const analysisText = response.text();

    return analysisText;
  } catch (error) {
    console.error('Error analyzing asset with Gemini:', error.message);
    throw error;
  }
}

/**
 * Parse Gemini response into sections
 */
function parseGeminiResponse(responseText) {
  const sections = {
    visualDescription: '',
    textOverlayDescription: '',
    audioDescription: '',
    mostDistinctThing: ''
  };

  // Try to extract sections using regex
  const section1Match = responseText.match(/SECTION 1[^\n]*VISUAL DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 2|$)/i);
  const section2Match = responseText.match(/SECTION 2[^\n]*TEXT OVERLAY DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 3|$)/i);
  const section3Match = responseText.match(/SECTION 3[^\n]*AUDIO DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 4|$)/i);
  const section4Match = responseText.match(/SECTION 4[^\n]*MOST DISTINCT[^\n]*\n([\s\S]*?)$/i);

  if (section1Match) sections.visualDescription = section1Match[1].trim();
  if (section2Match) sections.textOverlayDescription = section2Match[1].trim();
  if (section3Match) sections.audioDescription = section3Match[1].trim();
  if (section4Match) sections.mostDistinctThing = section4Match[1].trim();

  // If regex didn't work, try to split by section headers
  if (!sections.visualDescription) {
    const parts = responseText.split(/SECTION \d+/i);
    if (parts.length > 1) {
      sections.visualDescription = parts[1]?.replace(/VISUAL DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.textOverlayDescription = parts[2]?.replace(/TEXT OVERLAY DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.audioDescription = parts[3]?.replace(/AUDIO DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.mostDistinctThing = parts[4]?.replace(/MOST DISTINCT[^\n]*\n?/i, '').trim() || '';
    }
  }

  // If still no sections found, return the full text in visual description
  if (!sections.visualDescription && !sections.textOverlayDescription) {
    sections.visualDescription = responseText;
  }

  return sections;
}

/**
 * Get file extension from URL
 */
function getFileExtension(url, mediaType) {
  if (mediaType === 'Video') {
    return '.mp4';
  }
  const urlPath = url.split('?')[0];
  const ext = path.extname(urlPath).toLowerCase();
  return ext || '.jpg';
}

/**
 * Get new assets that haven't been analyzed yet
 * Optimized query using NOT EXISTS instead of LEFT JOIN for better performance
 */
async function getNewAssets() {
  // Use a more efficient query with NOT EXISTS and CTE for better performance
  const query = `
    WITH date_threshold AS (
      SELECT (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${DAYS_BACK} days' AS threshold_date
    ),
    recent_ads AS (
      SELECT DISTINCT p.raw_ad_id
      FROM t_ad_daily_performance p
      CROSS JOIN date_threshold dt
      WHERE p.date >= dt.threshold_date
    )
    SELECT DISTINCT
      a.raw_ad_id,
      a.name as ad_name,
      a.asset_id,
      COALESCE(c.name, 'Unknown Campaign') as campaign_name,
      CASE 
        WHEN il.raw_asset_id IS NOT NULL THEN 'Image'
        WHEN vl.raw_asset_id IS NOT NULL THEN 'Video'
        ELSE 'Unknown'
      END as media_format,
      il.url as image_url,
      vl.url as video_url
    FROM t_ad a
    INNER JOIN recent_ads ra ON ra.raw_ad_id = a.raw_ad_id
    LEFT JOIN t_ad_campaign c ON a.raw_campaign_id = c.raw_campaign_id
    LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
    LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
    WHERE a.raw_account_id = $1
      AND a.asset_id IS NOT NULL
      AND (il.url IS NOT NULL OR vl.url IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1 
        FROM t_asset_analysis fbaa 
        WHERE fbaa.asset_id = a.asset_id 
          AND fbaa.account_id = $1
      )
    ORDER BY a.raw_ad_id
  `;

  // Use a longer timeout for this specific query (5 minutes)
  // Get a client from the pool to set per-connection timeout
  const client = await pool.connect();
  try {
    // Set a longer timeout for this query (5 minutes = 300000ms)
    await client.query('SET statement_timeout = 300000');
    const result = await client.query(query, [ACCOUNT_ID]);
    return result.rows;
  } catch (error) {
    // If it's a timeout error, try one more time with retry logic
    const isTimeoutError = error.code === '57014' || error.message.includes('statement timeout');
    if (isTimeoutError) {
      console.warn(`  ⚠️  Query timeout, retrying once with longer timeout...`);
      await new Promise(resolve => setTimeout(resolve, 2000));
      try {
        await client.query('SET statement_timeout = 600000'); // 10 minutes on retry
        const result = await client.query(query, [ACCOUNT_ID]);
        return result.rows;
      } catch (retryError) {
        throw retryError;
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Save analysis results to database
 */
async function saveAnalysisToDatabase(asset, sections) {
  const assetUrl = asset.image_url || asset.video_url;
  
  const query = `
    INSERT INTO t_asset_analysis (
      account_id,
      raw_ad_id,
      ad_name,
      campaign_name,
      asset_id,
      asset_url,
      media_format,
      visual_description,
      text_overlay_description,
      audio_description,
      most_distinct_thing
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (account_id, asset_id) 
    DO UPDATE SET
      visual_description = EXCLUDED.visual_description,
      text_overlay_description = EXCLUDED.text_overlay_description,
      audio_description = EXCLUDED.audio_description,
      most_distinct_thing = EXCLUDED.most_distinct_thing,
      updated_at = NOW()
    RETURNING id
  `;

  const result = await queryWithRetry(query, [
    ACCOUNT_ID,
    asset.raw_ad_id,
    asset.ad_name,
    asset.campaign_name || 'Unknown Campaign',
    asset.asset_id,
    assetUrl,
    asset.media_format,
    sections.visualDescription,
    sections.textOverlayDescription,
    sections.audioDescription,
    sections.mostDistinctThing
  ]);

  return result.rows[0].id;
}

/**
 * Main function to process new assets
 */
async function processAssetAnalysisAssets() {
  let processedCount = 0;
  let errorCount = 0;
  let skippedCount = 0;

  try {
    console.log(`🚀 Starting Asset Analysis asset labeling (Cron Job)`);
    console.log(`📅 Account: ${ACCOUNT_ID}`);
    console.log(`📅 Looking for new assets from last ${DAYS_BACK} days...`);
    console.log(`🔍 Checking for assets that haven't been analyzed yet...\n`);

    // Get new assets that haven't been analyzed
    const assets = await getNewAssets();

    if (assets.length === 0) {
      console.log('✅ No new assets found to analyze. All assets have already been processed.');
      return {
        processed: 0,
        errors: 0,
        skipped: 0
      };
    }

    console.log(`✅ Found ${assets.length} new assets to analyze\n`);

    // Process each asset
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      const assetUrl = asset.image_url || asset.video_url;
      const mediaType = asset.media_format;

      // Periodic connection health check (every 50 assets)
      if (i > 0 && i % 50 === 0) {
        try {
          await queryWithRetry('SELECT 1', []);
          console.log(`  ✅ Connection health check passed (processed ${i} assets)`);
        } catch (healthError) {
          console.warn(`  ⚠️  Connection health check failed, but continuing...`);
        }
      }

      if (!assetUrl) {
        console.warn(`⚠️  Skipping asset ${asset.asset_id}: No URL found`);
        skippedCount++;
        continue;
      }

      console.log(`📊 Processing ${i + 1}/${assets.length}: ${asset.ad_name?.substring(0, 50)}... (${mediaType})`);

      let filePath = null;
      try {
        // Download file
        const fileExt = getFileExtension(assetUrl, mediaType);
        filePath = path.join(TEMP_DIR, `${asset.asset_id}${fileExt}`);
        
        console.log(`  ⬇️  Downloading from: ${assetUrl.substring(0, 80)}...`);
        await downloadFile(assetUrl, filePath);
        console.log(`  ✅ Downloaded`);

        // Analyze with Gemini
        console.log(`  🤖 Analyzing with Gemini 2.5 Flash...`);
        const analysisText = await analyzeAssetWithGemini(filePath, mediaType);
        
        // Parse response
        const sections = parseGeminiResponse(analysisText);

        // Save to database with retry
        try {
          const analysisId = await saveAnalysisToDatabase(asset, sections);
          console.log(`  ✅ Analysis saved to database (ID: ${analysisId})`);
          processedCount++;
        } catch (dbError) {
          // If database save fails, log but don't count as processed
          console.error(`  ❌ Database save failed for asset ${asset.asset_id}:`, dbError.message);
          errorCount++;
          // Still clean up the file
        }

        // Clean up downloaded file
        if (filePath && await fs.pathExists(filePath)) {
          await fs.remove(filePath);
        }

        // Add delay to avoid rate limiting
        if (i < assets.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay
        }

      } catch (error) {
        const isConnectionError = error.message.includes('Connection terminated') || 
                                  error.message.includes('connection') ||
                                  error.message.includes('ECONNRESET') ||
                                  error.message.includes('ETIMEDOUT');
        
        if (isConnectionError) {
          console.error(`  ❌ Connection error processing asset ${asset.asset_id}:`, error.message);
          console.log(`  🔄 Will retry on next run (asset not yet saved to database)`);
        } else {
          console.error(`  ❌ Error processing asset ${asset.asset_id}:`, error.message);
        }
        errorCount++;
        
        // Clean up file if it exists
        if (filePath && await fs.pathExists(filePath)) {
          try {
            await fs.remove(filePath);
          } catch (cleanupError) {
            // Ignore cleanup errors
          }
        }
        
        // For connection errors, wait a bit longer before continuing
        if (isConnectionError) {
          console.log(`  ⏳ Waiting 5 seconds before continuing...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
      }
    }

    // Clean up temp directory
    try {
      await fs.remove(TEMP_DIR);
    } catch (cleanupError) {
      // Ignore cleanup errors
    }

    console.log(`\n📊 Summary:`);
    console.log(`  ✅ Successfully processed: ${processedCount} assets`);
    console.log(`  ❌ Errors: ${errorCount} assets`);
    console.log(`  ⏭️  Skipped: ${skippedCount} assets`);

    return {
      processed: processedCount,
      errors: errorCount,
      skipped: skippedCount
    };

  } catch (error) {
    console.error('❌ Fatal error:', error);
    throw error;
  } finally {
    try {
      await pool.end();
      console.log('🔌 Database connection pool closed');
    } catch (closeError) {
      console.warn('⚠️  Error closing database pool:', closeError.message);
    }
  }
}

// Run the script
if (require.main === module) {
  processAssetAnalysisAssets()
    .then((result) => {
      console.log('\n🎉 Script completed successfully!');
      console.log(`📊 Final stats: ${result.processed} processed, ${result.errors} errors, ${result.skipped} skipped`);
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { processAssetAnalysisAssets };

