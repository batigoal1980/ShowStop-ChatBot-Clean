const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const ExcelJS = require('exceljs');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const { Readable } = require('stream');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const ACCOUNT_ID = 'act_1000000000000001';
const DAYS_BACK = 7;

// Create temp directory for downloads
const TEMP_DIR = path.join(__dirname, 'temp_assets');
fs.ensureDirSync(TEMP_DIR);

// Detailed prompt for Gemini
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
 * Main function to label all assets
 */
async function labelAssetAnalysisAssets() {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Asset Analysis');
  
  // Set up Excel columns
  worksheet.columns = [
    { header: 'Campaign Name', key: 'campaignName', width: 30 },
    { header: 'Ad Name', key: 'adName', width: 40 },
    { header: 'Asset ID', key: 'assetId', width: 20 },
    { header: 'Asset URL', key: 'assetUrl', width: 60 },
    { header: 'Visual Description', key: 'visualDescription', width: 80 },
    { header: 'TextOverlay Description', key: 'textOverlayDescription', width: 80 },
    { header: 'Audio Description', key: 'audioDescription', width: 80 },
    { header: 'MOST DISTINCT OR UNUSUAL THING ABOUT THE AD', key: 'mostDistinctThing', width: 80 }
  ];

  // Style header row
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E0E0' }
  };

  // Enable text wrapping for description columns
  const descriptionColumns = ['visualDescription', 'textOverlayDescription', 'audioDescription', 'mostDistinctThing'];
  descriptionColumns.forEach(colKey => {
    const col = worksheet.getColumn(colKey);
    col.alignment = { wrapText: true, vertical: 'top' };
  });

  // Define output path early (save to project root for visibility)
  const outputPath = path.join(__dirname, '..', `asset-analysis-${Date.now()}.xlsx`);
  let processedCount = 0;
  let errorCount = 0;

  try {
    console.log(`🚀 Starting asset labeling for account: ${ACCOUNT_ID}`);
    console.log(`📅 Fetching assets from last ${DAYS_BACK} days...`);
    console.log(`📄 Excel file will be saved to: ${outputPath}`);

    // Query assets from last 7 days
    const assetsQuery = `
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
      LEFT JOIN t_ad_campaign c ON a.raw_campaign_id = c.raw_campaign_id
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
      INNER JOIN t_ad_daily_performance p ON p.raw_ad_id = a.raw_ad_id
      WHERE a.raw_account_id = $1
        AND a.asset_id IS NOT NULL
        AND (il.url IS NOT NULL OR vl.url IS NOT NULL)
        AND p.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${DAYS_BACK} days'
      ORDER BY a.raw_ad_id
    `;

    const assetsResult = await pool.query(assetsQuery, [ACCOUNT_ID]);
    const assets = assetsResult.rows;

    if (assets.length === 0) {
      console.log('❌ No assets found for the last 7 days');
      return;
    }

    console.log(`✅ Found ${assets.length} assets to analyze`);

    // Process each asset
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      const assetUrl = asset.image_url || asset.video_url;
      const mediaType = asset.media_format;

      if (!assetUrl) {
        console.warn(`⚠️  Skipping asset ${asset.asset_id}: No URL found`);
        errorCount++;
        continue;
      }

      console.log(`\n📊 Processing ${i + 1}/${assets.length}: ${asset.ad_name} (${mediaType})`);

      let filePath = null;
      try {
        // Download file
        const fileExt = getFileExtension(assetUrl, mediaType);
        filePath = path.join(TEMP_DIR, `${asset.asset_id}${fileExt}`);
        
        console.log(`  ⬇️  Downloading from: ${assetUrl.substring(0, 80)}...`);
        await downloadFile(assetUrl, filePath);
        console.log(`  ✅ Downloaded to: ${filePath}`);

        // Analyze with Gemini
        console.log(`  🤖 Analyzing with Gemini 2.5 Flash...`);
        const analysisText = await analyzeAssetWithGemini(filePath, mediaType);
        
        // Parse response
        const sections = parseGeminiResponse(analysisText);

        // Add row to Excel
        worksheet.addRow({
          campaignName: asset.campaign_name || 'Unknown Campaign',
          adName: asset.ad_name,
          assetId: asset.asset_id,
          assetUrl: assetUrl,
          visualDescription: sections.visualDescription,
          textOverlayDescription: sections.textOverlayDescription,
          audioDescription: sections.audioDescription,
          mostDistinctThing: sections.mostDistinctThing
        });

        processedCount++;
        console.log(`  ✅ Analysis complete`);

        // Save Excel file after each successful processing
        await workbook.xlsx.writeFile(outputPath);
        console.log(`  💾 Excel file updated (${processedCount + errorCount}/${assets.length} assets)`);

        // Clean up downloaded file
        await fs.remove(filePath);

        // Add delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 second delay

      } catch (error) {
        console.error(`  ❌ Error processing asset ${asset.asset_id}:`, error.message);
        errorCount++;
        
        // Still add row with error info
        worksheet.addRow({
          campaignName: asset.campaign_name || 'Unknown Campaign',
          adName: asset.ad_name,
          assetId: asset.asset_id,
          assetUrl: assetUrl || 'N/A',
          visualDescription: `ERROR: ${error.message}`,
          textOverlayDescription: '',
          audioDescription: '',
          mostDistinctThing: ''
        });

        // Save Excel file after each error (to preserve progress)
        await workbook.xlsx.writeFile(outputPath);
        console.log(`  💾 Excel file updated (${processedCount + errorCount}/${assets.length} assets)`);

        // Clean up file if it exists
        if (filePath && await fs.pathExists(filePath)) {
          await fs.remove(filePath);
        }
      }
    }

    // Final save (file is already saved after each asset, but this ensures it's up to date)
    await workbook.xlsx.writeFile(outputPath);
    console.log(`\n✨ Excel file finalized: ${outputPath}`);

    // Clean up temp directory
    await fs.remove(TEMP_DIR);
    console.log(`🧹 Cleaned up temporary files`);

    console.log(`\n📊 Summary:`);
    console.log(`  ✅ Successfully processed: ${processedCount} assets`);
    console.log(`  ❌ Errors: ${errorCount} assets`);
    console.log(`  📄 Excel file: ${outputPath}`);

  } catch (error) {
    console.error('❌ Fatal error:', error);
    
    // Save Excel file even if there's an error (so we don't lose progress)
    try {
      if (processedCount > 0 || errorCount > 0) {
        console.log(`\n💾 Saving Excel file with partial results...`);
        await workbook.xlsx.writeFile(outputPath);
        console.log(`✨ Excel file saved to: ${outputPath} (partial results)`);
      }
    } catch (saveError) {
      console.error('❌ Failed to save Excel file:', saveError.message);
    }
    
    throw error;
  } finally {
    // Always save the file before closing (in case it wasn't saved yet)
    try {
      const rowCount = worksheet.rowCount;
      if (rowCount > 1) { // More than just the header row
        console.log(`\n💾 Ensuring Excel file is saved...`);
        await workbook.xlsx.writeFile(outputPath);
        console.log(`✨ Excel file saved to: ${outputPath}`);
      }
    } catch (saveError) {
      console.error('❌ Failed to save Excel file in finally block:', saveError.message);
    }
    
    await pool.end();
  }
}

// Run the script
if (require.main === module) {
  labelAssetAnalysisAssets()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { labelAssetAnalysisAssets };

