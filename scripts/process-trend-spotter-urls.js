#!/usr/bin/env node
/**
 * Trend Spotter URL Processor
 * 
 * This script:
 * 1. Uses Apify to download videos from TikTok/Instagram URLs
 * 2. Analyzes each video with Gemini (4-label analysis)
 * 3. Generates a trend template from common elements
 */

const { ApifyClient } = require('apify-client');
const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Anthropic } = require('@anthropic-ai/sdk');
const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');
const apifyQueue = require('./apify-queue-manager');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { uploadCoverToS3 } = require('./lib/upload-cover-to-s3');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Initialize Apify
const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

if (!process.env.APIFY_API_TOKEN && !process.env.APIFY_TOKEN) {
  console.warn('⚠️  Warning: APIFY_API_TOKEN not set. Apify functionality will not work.');
}

// Initialize S3 client
const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-2',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  }
});

const S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || 'showstop-trend-ig';

// Create temp directory
const TEMP_DIR = path.join(__dirname, 'temp_trend_videos');
fs.ensureDirSync(TEMP_DIR);

// Same analysis prompt as asset-labeling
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
      method: 'GET',
      url: url,
      responseType: 'stream',
      timeout: 300000 // 5 minutes
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
  } catch (error) {
    console.error(`    ❌ Error downloading file: ${error.message}`);
    throw error;
  }
}

/**
 * Upload file to S3 bucket
 * @param {string} filePath - Local file path
 * @param {string} s3Key - S3 object key (path in bucket)
 * @returns {string} S3 URL of uploaded file
 */
async function uploadToS3(filePath, s3Key) {
  try {
    const fileContent = await fs.readFile(filePath);
    const contentType = path.extname(filePath).toLowerCase() === '.mp4' ? 'video/mp4' : 'application/octet-stream';
    
    const command = new PutObjectCommand({
      Bucket: S3_BUCKET_NAME,
      Key: s3Key,
      Body: fileContent,
      ContentType: contentType
      // Note: Public access is handled by bucket policy, not ACLs
    });
    
    await s3Client.send(command);
    
    // Return S3 URL
    const s3Url = `https://${S3_BUCKET_NAME}.s3.${process.env.AWS_REGION || 'us-east-2'}.amazonaws.com/${s3Key}`;
    return s3Url;
  } catch (error) {
    console.error(`    ❌ Error uploading to S3: ${error.message}`);
    throw error;
  }
}

/**
 * Analyze asset with Gemini
 */
async function analyzeAssetWithGemini(filePath, mediaType) {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    
    const stats = await fs.stat(filePath);
    const fileSizeMB = stats.size / (1024 * 1024);
    
    if (mediaType === 'Image' && fileSizeMB > 20) {
      throw new Error(`Image file too large: ${fileSizeMB.toFixed(2)}MB (max 20MB)`);
    }
    if (mediaType === 'Video' && fileSizeMB > 2000) {
      throw new Error(`Video file too large: ${fileSizeMB.toFixed(2)}MB (max 2GB)`);
    }
    
    const fileData = await fs.readFile(filePath);
    const base64Data = fileData.toString('base64');
    
    const mimeType = mediaType === 'Video' 
      ? 'video/mp4' 
      : filePath.endsWith('.png') ? 'image/png' 
      : filePath.endsWith('.jpg') || filePath.endsWith('.jpeg') ? 'image/jpeg'
      : filePath.endsWith('.gif') ? 'image/gif'
      : filePath.endsWith('.webp') ? 'image/webp'
      : 'image/jpeg';
    
    const filePart = {
      inlineData: {
        data: base64Data,
        mimeType: mimeType
      }
    };

    console.log(`    📤 Sending ${mediaType.toLowerCase()} to Gemini (${fileSizeMB.toFixed(2)}MB)...`);
    const result = await model.generateContent([filePart, ANALYSIS_PROMPT]);
    const response = await result.response;
    const analysisText = response.text();

    return analysisText;
  } catch (error) {
    console.error('    ❌ Error analyzing asset with Gemini:', error.message);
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

  const section1Match = responseText.match(/SECTION 1[^\n]*VISUAL DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 2|$)/i);
  const section2Match = responseText.match(/SECTION 2[^\n]*TEXT OVERLAY DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 3|$)/i);
  const section3Match = responseText.match(/SECTION 3[^\n]*AUDIO DESCRIPTION[^\n]*\n([\s\S]*?)(?=SECTION 4|$)/i);
  const section4Match = responseText.match(/SECTION 4[^\n]*MOST DISTINCT[^\n]*\n([\s\S]*?)$/i);

  if (section1Match) sections.visualDescription = section1Match[1].trim();
  if (section2Match) sections.textOverlayDescription = section2Match[1].trim();
  if (section3Match) sections.audioDescription = section3Match[1].trim();
  if (section4Match) sections.mostDistinctThing = section4Match[1].trim();

  if (!sections.visualDescription) {
    const parts = responseText.split(/SECTION \d+/i);
    if (parts.length > 1) {
      sections.visualDescription = parts[1]?.replace(/VISUAL DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.textOverlayDescription = parts[2]?.replace(/TEXT OVERLAY DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.audioDescription = parts[3]?.replace(/AUDIO DESCRIPTION[^\n]*\n?/i, '').trim() || '';
      sections.mostDistinctThing = parts[4]?.replace(/MOST DISTINCT[^\n]*\n?/i, '').trim() || '';
    }
  }

  if (!sections.visualDescription && !sections.textOverlayDescription) {
    sections.visualDescription = responseText;
  }

  return sections;
}

/**
 * Extract platform from URL
 */
function getPlatformFromUrl(url) {
  if (url.includes('tiktok.com')) return 'tiktok';
  if (url.includes('instagram.com')) return 'instagram';
  return 'unknown';
}

/** Normalize URL for matching: strip query and trailing slash. */
function normalizeUrlForMatch(url) {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\?.*$/, '').replace(/\/+$/, '');
}

/** Extract TikTok video ID from URL (e.g. 7190656799656168705 from .../video/7190656799656168705). */
function getTiktokVideoId(url) {
  if (!url || typeof url !== 'string') return null;
  const m = url.match(/\/video\/(\d+)/);
  return m ? m[1] : null;
}

/** Extract Instagram shortcode from URL (e.g. DR0FbRkEh1G from .../reel/, /reels/, /p/, or /tv/). */
function getInstagramShortCode(url) {
  if (!url || typeof url !== 'string') return null;
  const m = url.match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

/**
 * Process multiple URLs in bulk with Apify (actual implementation)
 * This is called by the queue manager - can handle single URL or array of URLs
 */
async function processBulkUrlsWithApifyImpl(urlOrUrls) {
  const urls = Array.isArray(urlOrUrls) ? urlOrUrls : [urlOrUrls];
  const isBulk = Array.isArray(urlOrUrls);
  
  if (urls.length === 0) {
    return isBulk ? [] : null;
  }
  
  // Group URLs by platform
  const urlsByPlatform = {
    tiktok: [],
    instagram: []
  };
  
  urls.forEach(url => {
    const platform = getPlatformFromUrl(url);
    if (platform === 'tiktok') {
      urlsByPlatform.tiktok.push(url);
    } else if (platform === 'instagram') {
      urlsByPlatform.instagram.push(url);
    }
  });
  
  const results = [];
  
  // Process TikTok URLs in bulk
  if (urlsByPlatform.tiktok.length > 0) {
    const tiktokResults = await processPlatformUrls('tiktok', urlsByPlatform.tiktok);
    results.push(...tiktokResults);
  }
  
  // Process Instagram URLs in bulk
  if (urlsByPlatform.instagram.length > 0) {
    const instagramResults = await processPlatformUrls('instagram', urlsByPlatform.instagram);
    results.push(...instagramResults);
  }
  
  // Return single result for single URL, array for bulk
  return isBulk ? results : (results[0] || null);
}

/**
 * Process URLs for a specific platform in bulk
 */
async function processPlatformUrls(platform, urls) {
  try {
    let actorId;
    let input;
    
    if (platform === 'tiktok') {
      // TikTok scraper actor - process all URLs in one job
      actorId = 'OtzYfK1ndEGdwWFKQ';
      input = {
        postURLs: urls, // Array of video URLs - bulk processing
        shouldDownloadVideos: true,
        shouldDownloadCovers: false,
        shouldDownloadSubtitles: false,
        shouldDownloadSlideshowImages: false
      };
    } else if (platform === 'instagram') {
      // Instagram scraper actor - process all URLs in one job
      actorId = 'shu8hvrXbJbY3Eb9W';
      input = {
        directUrls: urls, // Array of URLs - bulk processing
        resultsType: 'posts',
        resultsLimit: urls.length, // One result per URL
        searchType: 'hashtag',
        searchLimit: 1,
        addParentData: false
      };
    } else {
      console.warn(`    ⚠️  Unsupported platform: ${platform}`);
      return [];
    }
    
    console.log(`    📦 Processing ${urls.length} ${platform} URL(s) in bulk...`);
    const run = await apifyClient.actor(actorId).call(input);
    console.log(`    ✅ Apify bulk run completed: ${run.id} (${urls.length} URLs)`);
    
    // Fetch results from dataset
    const { items } = await apifyClient.dataset(run.defaultDatasetId).listItems();
    
    if (!items || items.length === 0) {
      console.warn(`    ⚠️  No results from Apify for ${urls.length} ${platform} URL(s)`);
      return urls.map(() => null); // Return null for each URL
    }
    
    // Process each result and match it to the original URL.
    // Match by normalized URL or (TikTok) video ID. Never assign an item to a non-matching URL.
    const processedResults = [];
    const normInput = (u) => normalizeUrlForMatch(u);

    // Work on a copy so we can remove matched items and avoid reusing them
    let remainingItems = [...items];

    for (const url of urls) {
      const urlNorm = normInput(url);
      const videoId = platform === 'tiktok' ? getTiktokVideoId(url) : null;
      const shortCode = platform === 'instagram' ? getInstagramShortCode(url) : null;

      const getItemUrl = (item) => item.url || item.postUrl || item.postURL || item.webVideoUrl || item.webVideoURL || item.directUrl || item.direct_url || item.webUrl || item.web_url;

      let itemIndex = remainingItems.findIndex(item => {
        const itemUrl = getItemUrl(item);
        if (itemUrl) {
          const itemNorm = normInput(itemUrl);
          if (itemNorm === urlNorm) return true;
          if (itemNorm && urlNorm && (itemNorm.includes(urlNorm) || urlNorm.includes(itemNorm))) return true;
        }
        if (platform === 'tiktok' && videoId) {
          const itemVideoId = getTiktokVideoId(getItemUrl(item)) || (item.id && String(item.id));
          if (itemVideoId === videoId) return true;
        }
        if (platform === 'instagram' && shortCode) {
          const rawCode =
            item.shortCode ||
            item.shortcode ||
            (itemUrl && getInstagramShortCode(itemUrl)) ||
            (item.id && String(item.id));
          const itemShortCode = rawCode ? String(rawCode).trim() : null;
          if (itemShortCode && itemShortCode === shortCode) return true;
        }
        return false;
      });

      let item = itemIndex >= 0 ? remainingItems[itemIndex] : null;
      if (itemIndex >= 0) {
        remainingItems.splice(itemIndex, 1);
      } else {
        console.warn(`    ⚠️  No matching Apify result for URL (skipping to avoid wrong row update): ${url.substring(0, 80)}...`);
        processedResults.push(null);
        continue;
      }

      // Try multiple possible field names for video URL
      // Different platforms may have different field structures
      let videoUrl = null;
      
      if (platform === 'instagram') {
        // Instagram-specific fields - prioritize Apify's permanent media URLs (like TikTok)
        // These are permanent URLs hosted by Apify, not CDN cache URLs that expire
        if (item.mediaUrls && Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0) {
          // mediaUrls is an array, get the first video URL (Apify's permanent media URL)
          videoUrl = item.mediaUrls[0];
        } else if (item.mediaUrls && typeof item.mediaUrls === 'string') {
          videoUrl = item.mediaUrls;
        } else if (item.apifyMediaUrl) {
          // Apify's permanent media URL
          videoUrl = item.apifyMediaUrl;
        } else if (item.downloadUrl) {
          // Apify's permanent download URL
          videoUrl = item.downloadUrl;
        } else if (item.videoDownloadUrl) {
          // Alternative Apify download URL
          videoUrl = item.videoDownloadUrl;
        } else if (item.videoUrl) {
          // Fallback to videoUrl (may be CDN cache URL)
          videoUrl = item.videoUrl;
        } else if (item.video_url) {
          videoUrl = item.video_url;
        } else if (item.mediaUrl) {
          videoUrl = item.mediaUrl;
        } else if (item.media_url) {
          videoUrl = item.media_url;
        } else if (item.url && item.type === 'Video') {
          videoUrl = item.url;
        } else if (item.displayUrl) {
          videoUrl = item.displayUrl;
        } else if (item.display_url) {
          videoUrl = item.display_url;
        }
      } else {
        // TikTok-specific fields
        if (item.mediaUrls && Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0) {
          // mediaUrls is an array, get the first video URL
          videoUrl = item.mediaUrls[0];
        } else if (item.mediaUrls && typeof item.mediaUrls === 'string') {
          videoUrl = item.mediaUrls;
        } else if (item.webVideoUrl) {
          videoUrl = item.webVideoUrl;
        } else if (item.submittedVideoUrl) {
          videoUrl = item.submittedVideoUrl;
        } else if (item.videoUrl) {
          videoUrl = item.videoUrl;
        } else if (item.video) {
          videoUrl = item.video;
        } else if (item.mediaUrl) {
          videoUrl = item.mediaUrl;
        } else if (item.videoDownloadUrl) {
          videoUrl = item.videoDownloadUrl;
        } else if (item.videoUrlNoWaterMark || item.videoUrlNoWatermark) {
          videoUrl = item.videoUrlNoWaterMark || item.videoUrlNoWatermark;
        } else if (item.downloadUrl) {
          videoUrl = item.downloadUrl;
        }
      }
      
      if (videoUrl) {
        processedResults.push({
          sourceUrl: url,
          platform: platform,
          videoUrl: videoUrl,
          metadata: item
        });
      } else {
        console.warn(`    ⚠️  No video URL found in Apify result for ${url}`);
        processedResults.push(null);
      }
    }
    
    return processedResults;
  } catch (error) {
    console.error(`    ❌ Error processing ${urls.length} ${platform} URL(s): ${error.message}`);
    return urls.map(() => null); // Return null for each URL on error
  }
}

/**
 * Use Apify to download videos from URLs (with global queue management and bulk processing)
 * The queue manager ensures we never exceed 8 concurrent Apify tasks globally
 * URLs are batched by platform and processed in bulk to optimize memory usage
 */
async function downloadVideosWithApify(urls) {
  console.log(`\n📥 Downloading ${urls.length} videos using Apify (with queue management, max 8 concurrent jobs, bulk processing)...`);
  
  const queueStatus = apifyQueue.getStatus();
  console.log(`  📊 Queue status: ${queueStatus.active} active, ${queueStatus.queued} queued, ${queueStatus.availableSlots} slots available`);
  
  // Group URLs by platform for bulk processing
  const urlsByPlatform = {
    tiktok: [],
    instagram: []
  };
  
  urls.forEach(url => {
    const platform = getPlatformFromUrl(url);
    if (platform === 'tiktok') {
      urlsByPlatform.tiktok.push(url);
    } else if (platform === 'instagram') {
      urlsByPlatform.instagram.push(url);
    }
  });
  
  const allResults = [];
  
  // Process TikTok URLs in bulk (one job for all TikTok URLs)
  if (urlsByPlatform.tiktok.length > 0) {
    const tiktokPromise = apifyQueue.enqueue(urlsByPlatform.tiktok, 'tiktok', processBulkUrlsWithApifyImpl);
    allResults.push(tiktokPromise);
  }
  
  // Process Instagram URLs in bulk (one job for all Instagram URLs)
  if (urlsByPlatform.instagram.length > 0) {
    const instagramPromise = apifyQueue.enqueue(urlsByPlatform.instagram, 'instagram', processBulkUrlsWithApifyImpl);
    allResults.push(instagramPromise);
  }
  
  // Wait for all bulk jobs to complete
  const results = await Promise.allSettled(allResults);
  
  // Flatten results (each bulk job returns an array)
  const validResults = [];
  results.forEach(result => {
    if (result.status === 'fulfilled' && result.value) {
      if (Array.isArray(result.value)) {
        // Bulk result - add all items
        result.value.forEach(item => {
          if (item !== null) {
            validResults.push(item);
          }
        });
      } else if (result.value !== null) {
        // Single result
        validResults.push(result.value);
      }
    }
  });
  
  console.log(`\n✅ Completed: ${validResults.length}/${urls.length} videos downloaded successfully`);
  
  return validResults;
}

/**
 * Build library and video row values from an analysis (for UPDATE by source_url).
 * Returns { library: { ... }, videos: { ... } } with the same fields used in saveVideoToLibrary / saveTrendTemplate.
 */
function buildUpdateRowFromAnalysis(analysis) {
  const rawApifyMetadata = analysis.rawApifyMetadata || {};
  const apifyMeta = analysis.apifyMetadata || {};
  const musicMeta = apifyMeta.musicMeta || rawApifyMetadata.musicMeta || {};

  let hashtags = [];
  if (rawApifyMetadata.hashtags && Array.isArray(rawApifyMetadata.hashtags)) {
    hashtags = rawApifyMetadata.hashtags.map(tag => {
      if (typeof tag === 'string') return tag.replace('#', '');
      if (tag && typeof tag === 'object' && tag.name) return tag.name;
      return String(tag).replace('#', '');
    }).filter(Boolean);
  } else if (rawApifyMetadata.text) {
    const text = rawApifyMetadata.text || rawApifyMetadata.caption || '';
    const hashtagMatches = text.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
    if (hashtagMatches) {
      hashtags = hashtagMatches.map(tag => tag.replace('#', '').trim()).filter(Boolean);
    }
  }
  hashtags = [...new Set(hashtags)];

  const safeDate = (value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') {
      if (value.toString().length === 10) return new Date(value * 1000);
      return new Date(value);
    }
    if (typeof value === 'string') {
      const parsed = new Date(value);
      return isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
  };
  let postedDate = null;
  if (rawApifyMetadata.createTimeISO) postedDate = safeDate(rawApifyMetadata.createTimeISO);
  else if (rawApifyMetadata.createTime) postedDate = safeDate(rawApifyMetadata.createTime);
  else if (rawApifyMetadata.timestamp) postedDate = safeDate(rawApifyMetadata.timestamp);
  else if (rawApifyMetadata.takenAt) postedDate = safeDate(rawApifyMetadata.takenAt);
  if (postedDate && (isNaN(postedDate.getTime()) || !isFinite(postedDate.getTime()))) postedDate = null;

  let creatorUsername = rawApifyMetadata.ownerUsername || rawApifyMetadata.ownerFullName ||
    rawApifyMetadata.authorMeta?.uniqueId || rawApifyMetadata.authorMeta?.name ||
    rawApifyMetadata.author?.username || rawApifyMetadata.username || apifyMeta.authorUsername;
  if (!creatorUsername) {
    const urlMatch = analysis.sourceUrl.match(/@([^\/\?]+)/);
    if (urlMatch) creatorUsername = urlMatch[1];
  }

  const likes = rawApifyMetadata.diggCount ?? rawApifyMetadata.likeCount ?? rawApifyMetadata.likesCount ?? rawApifyMetadata.likes ?? rawApifyMetadata.like_count ?? rawApifyMetadata.likes_count ?? rawApifyMetadata.edge_media_preview_like?.count ?? apifyMeta.likes ?? 0;
  const comments = rawApifyMetadata.commentCount ?? rawApifyMetadata.commentsCount ?? rawApifyMetadata.comments ?? rawApifyMetadata.comment_count ?? rawApifyMetadata.comments_count ?? rawApifyMetadata.edge_media_to_comment?.count ?? apifyMeta.comments ?? 0;
  const shares = rawApifyMetadata.shareCount ?? rawApifyMetadata.shares ?? rawApifyMetadata.share_count ?? rawApifyMetadata.shares_count ?? apifyMeta.shares ?? 0;
  const views = rawApifyMetadata.playCount ?? rawApifyMetadata.videoPlayCount ?? rawApifyMetadata.videoViewCount ?? rawApifyMetadata.viewCount ?? rawApifyMetadata.views ?? rawApifyMetadata.view_count ?? rawApifyMetadata.views_count ?? rawApifyMetadata.video_view_count ?? rawApifyMetadata.edge_media_preview?.count ?? apifyMeta.views ?? 0;

  const apifyCaption = rawApifyMetadata.text || rawApifyMetadata.caption || apifyMeta.caption || apifyMeta.text || null;
  const apifyMusicName = musicMeta.musicName || musicMeta.name || rawApifyMetadata.musicMeta?.musicName || null;
  const apifyMusicAuthor = musicMeta.musicAuthor || musicMeta.authorName || rawApifyMetadata.musicMeta?.musicAuthor || null;
  const apifyMetadataJson = JSON.stringify(rawApifyMetadata);
  const apifyPostedDate = (postedDate && !isNaN(postedDate.getTime()) && isFinite(postedDate.getTime())) ? postedDate : null;

  return {
    library: {
      video_url: analysis.videoUrl,
      visual_description: analysis.visualDescription,
      text_overlay_description: analysis.textOverlayDescription,
      audio_description: analysis.audioDescription,
      most_distinct_thing: analysis.mostDistinctThing,
      apify_hashtags: hashtags,
      apify_caption: apifyCaption,
      apify_music_name: apifyMusicName,
      apify_music_author: apifyMusicAuthor,
      apify_author_username: creatorUsername,
      apify_likes: likes,
      apify_comments: comments,
      apify_shares: shares,
      apify_views: views,
      apify_posted_date: apifyPostedDate,
      apify_metadata: apifyMetadataJson
    },
    videos: {
      video_url: analysis.videoUrl,
      visual_description: analysis.visualDescription,
      text_overlay_description: analysis.textOverlayDescription,
      audio_description: analysis.audioDescription,
      most_distinct_thing: analysis.mostDistinctThing,
      apify_hashtags: Array.isArray(apifyMeta.hashtags) ? apifyMeta.hashtags : (apifyMeta.hashtags_ig || []),
      apify_caption: apifyMeta.caption || apifyMeta.text || null,
      apify_music_name: apifyMusicName,
      apify_music_author: apifyMusicAuthor,
      apify_author_username: apifyMeta.authorMeta?.name || apifyMeta.authorMeta?.uniqueId || null,
      apify_likes: likes,
      apify_comments: comments,
      apify_shares: shares,
      apify_views: views,
      apify_metadata: JSON.stringify(apifyMeta)
    }
  };
}

/**
 * Save video to library
 */
async function saveVideoToLibrary(analysis, userId, isHidden = false) {
  const client = await pool.connect();
  try {
    // Use default system user ID if userId is null (for Chrome extension requests without auth)
    const finalUserId = userId || 'act_1000000000000001';
    
    // Log userId for debugging
    if (!userId) {
      console.log(`      ⚠️  Warning: userId is null/undefined in saveVideoToLibrary, using hardcoded 'act_1000000000000001'`);
    }
    
    // Get the raw Apify metadata (the full item from Apify) - this is the PRIMARY source
    const rawApifyMetadata = analysis.rawApifyMetadata || {};
    const apifyMeta = analysis.apifyMetadata || {};
    const musicMeta = apifyMeta.musicMeta || rawApifyMetadata.musicMeta || {};
    
    // Extract hashtags from text if not in array
    let hashtags = [];
    if (rawApifyMetadata.hashtags && Array.isArray(rawApifyMetadata.hashtags)) {
      hashtags = rawApifyMetadata.hashtags.map(tag => {
        if (typeof tag === 'string') return tag.replace('#', '');
        if (tag && typeof tag === 'object' && tag.name) return tag.name;
        return String(tag).replace('#', '');
      }).filter(Boolean);
    } else if (rawApifyMetadata.text) {
      // Extract from text field
      const text = rawApifyMetadata.text || rawApifyMetadata.caption || '';
      const hashtagMatches = text.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
      if (hashtagMatches) {
        hashtags = hashtagMatches.map(tag => tag.replace('#', '').trim()).filter(Boolean);
      }
    }
    hashtags = [...new Set(hashtags)]; // Remove duplicates
    
    // Extract date - prioritize createTimeISO
    // Use the same safeDate helper function from the main processing logic
    const safeDate = (value) => {
      if (value === null || value === undefined) return null;
      if (typeof value === 'number') {
        // If it's a number, check if it's seconds (10 digits) or milliseconds (13 digits)
        if (value.toString().length === 10) {
          return new Date(value * 1000);
        }
        return new Date(value);
      }
      if (typeof value === 'string') {
        // If it's already an ISO string, parse it directly
        const parsed = new Date(value);
        return isNaN(parsed.getTime()) ? null : parsed;
      }
      return null;
    };
    
    let postedDate = null;
    if (rawApifyMetadata.createTimeISO) {
      postedDate = safeDate(rawApifyMetadata.createTimeISO);
    } else if (rawApifyMetadata.createTime) {
      postedDate = safeDate(rawApifyMetadata.createTime);
    } else if (rawApifyMetadata.timestamp) {
      postedDate = safeDate(rawApifyMetadata.timestamp);
    } else if (rawApifyMetadata.takenAt) {
      postedDate = safeDate(rawApifyMetadata.takenAt);
    }
    
    // Validate the date before using it
    if (postedDate && (isNaN(postedDate.getTime()) || !isFinite(postedDate.getTime()))) {
      console.warn(`      ⚠️  Invalid date parsed, setting to null`);
      postedDate = null;
    }
    
    // Extract creator username
    // Check Instagram fields first (ownerUsername), then TikTok fields, then fallback
    let creatorUsername = rawApifyMetadata.ownerUsername ||  // Instagram Apify format
                         rawApifyMetadata.ownerFullName ||   // Instagram full name (fallback)
                         rawApifyMetadata.authorMeta?.uniqueId ||  // TikTok
                         rawApifyMetadata.authorMeta?.name ||     // TikTok
                         rawApifyMetadata.author?.username ||     // Generic
                         rawApifyMetadata.username ||             // Generic
                         apifyMeta.authorUsername;
    
    // Extract from URL if still not found
    if (!creatorUsername) {
      const urlMatch = analysis.sourceUrl.match(/@([^\/\?]+)/);
      if (urlMatch) creatorUsername = urlMatch[1];
    }
    
    // Store the FULL raw Apify response as JSONB (this is the PRIMARY source)
    // This includes ALL fields from Apify - nothing is filtered or modified
    const fullApifyData = rawApifyMetadata;
    
    // Log what we're storing (first video only for debugging)
    if (Object.keys(fullApifyData).length > 0) {
      console.log(`      💾 Storing ${Object.keys(fullApifyData).length} Apify fields in apify_metadata JSONB`);
    }
    
    const insertResult = await client.query(`
      INSERT INTO t_trend_spotter_library (
        user_id, source_url, platform, video_url,
        visual_description, text_overlay_description,
        audio_description, most_distinct_thing,
        apify_hashtags, apify_caption, apify_music_name, apify_music_author,
        apify_author_username, apify_likes, apify_comments, apify_shares, apify_views,
        apify_posted_date, apify_metadata, is_hidden
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
    ON CONFLICT (user_id, source_url) DO UPDATE SET is_hidden = EXCLUDED.is_hidden
    RETURNING id
  `, [
    finalUserId,
    analysis.sourceUrl,
    analysis.platform,
    analysis.videoUrl,
    analysis.visualDescription,
    analysis.textOverlayDescription,
    analysis.audioDescription,
    analysis.mostDistinctThing,
    hashtags,
    rawApifyMetadata.text || rawApifyMetadata.caption || apifyMeta.caption || apifyMeta.text || null,
    musicMeta.musicName || musicMeta.name || rawApifyMetadata.musicMeta?.musicName || null,
    musicMeta.musicAuthor || musicMeta.authorName || rawApifyMetadata.musicMeta?.musicAuthor || null,
    creatorUsername || null,
    // Likes: Check TikTok fields first, then Instagram fields (snake_case and camelCase)
    rawApifyMetadata.diggCount || 
    rawApifyMetadata.likeCount || 
    rawApifyMetadata.likesCount ||  // Instagram Apify format
    rawApifyMetadata.likes || 
    rawApifyMetadata.like_count || 
    rawApifyMetadata.likes_count ||
    rawApifyMetadata.edge_media_preview_like?.count ||
    rawApifyMetadata.edge_liked_by?.count ||
    apifyMeta.likes || 0,
    // Comments: Check TikTok fields first, then Instagram fields
    rawApifyMetadata.commentCount || 
    rawApifyMetadata.commentsCount ||  // Instagram Apify format
    rawApifyMetadata.comments || 
    rawApifyMetadata.comment_count || 
    rawApifyMetadata.comments_count ||
    rawApifyMetadata.edge_media_to_comment?.count ||
    apifyMeta.comments || 0,
    // Shares: Check TikTok fields first, then Instagram fields
    // Note: Instagram doesn't provide public share counts, so this will be 0 for Instagram posts
    rawApifyMetadata.shareCount || 
    rawApifyMetadata.shares || 
    rawApifyMetadata.share_count || 
    rawApifyMetadata.shares_count ||
    apifyMeta.shares || 0,
    // Views: Check TikTok fields first, then Instagram fields
    rawApifyMetadata.playCount || 
    rawApifyMetadata.videoPlayCount ||  // Instagram Apify format
    rawApifyMetadata.videoViewCount ||  // Instagram Apify format
    rawApifyMetadata.viewCount || 
    rawApifyMetadata.views || 
    rawApifyMetadata.view_count || 
    rawApifyMetadata.views_count ||
    rawApifyMetadata.video_view_count ||
    rawApifyMetadata.edge_media_preview?.count ||
    apifyMeta.views || 0,
    (postedDate && !isNaN(postedDate.getTime()) && isFinite(postedDate.getTime())) ? postedDate : null,
    JSON.stringify(fullApifyData), // Store FULL raw Apify response as PRIMARY source
    isHidden // Mark as hidden if paywall was hit
  ]);
    const libraryVideoId = insertResult.rows && insertResult.rows[0] ? insertResult.rows[0].id : null;

    // Upsert cover URL into t_trend_spotter_video_covers (join to library on source_url); store image in S3 for future reference
    const coverUrl = rawApifyMetadata.videoMeta?.coverUrl || rawApifyMetadata.videoMeta?.originalCoverUrl || rawApifyMetadata.dynamicCover || rawApifyMetadata.originCover || rawApifyMetadata.cover || rawApifyMetadata.coverUrl || rawApifyMetadata.cover_url || (rawApifyMetadata.coverUrls && rawApifyMetadata.coverUrls[0]) || rawApifyMetadata.displayUrl || rawApifyMetadata.display_url || (Array.isArray(rawApifyMetadata.hashtags) && rawApifyMetadata.hashtags.find((h) => h?.cover?.trim())?.cover) || null;
    if (coverUrl && typeof coverUrl === 'string' && coverUrl.trim()) {
      const coverS3Url = await uploadCoverToS3(coverUrl.trim(), analysis.sourceUrl);
      await client.query(`
        INSERT INTO t_trend_spotter_video_covers (source_url, cover_url, cover_s3_url, platform)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (source_url) DO UPDATE SET
          cover_url = EXCLUDED.cover_url,
          cover_s3_url = COALESCE(EXCLUDED.cover_s3_url, t_trend_spotter_video_covers.cover_s3_url),
          platform = EXCLUDED.platform,
          updated_at = NOW()
      `, [analysis.sourceUrl, coverUrl.trim(), coverS3Url, analysis.platform || null]);
    }
    return libraryVideoId;
  } finally {
    client.release();
  }
}

/**
 * Check which URLs already exist in the database for a given user
 */
async function checkExistingVideos(urls, userId) {
  const client = await pool.connect();
  try {
    const finalUserId = userId || 'act_1000000000000001';
    
    // Query database for existing videos
    const result = await client.query(
      'SELECT source_url FROM t_trend_spotter_library WHERE user_id = $1 AND source_url = ANY($2::text[])',
      [finalUserId, urls]
    );
    
    const existingUrls = new Set(result.rows.map(row => row.source_url));
    return existingUrls;
  } finally {
    client.release();
  }
}

/**
 * Analyze all videos and generate trend template
 */
async function processTrendSpotterUrls(urls, userId = null, addToLibrary = false, libraryVideos = null, customTrendName = null, shouldHide = false, options = {}) {
  const returnAnalysesOnly = options.returnAnalysesOnly === true;
  try {
    let videoAnalyses = [];
    let existingUrls = new Set(); // Track skipped duplicates
    
    // If using library videos, skip Apify and Gemini processing
    if (libraryVideos && libraryVideos.length > 0) {
      console.log(`\n📚 Using ${libraryVideos.length} videos from library (skipping Apify/Gemini)...`);
      // Map library videos to analysis format - include both Gemini analysis and Apify metadata
      videoAnalyses = libraryVideos.map(v => {
        // Parse apify_metadata if it's a string
        let apifyMeta = v.apify_metadata;
        if (typeof apifyMeta === 'string') {
          try {
            apifyMeta = JSON.parse(apifyMeta);
          } catch (e) {
            console.warn(`      ⚠️  Could not parse apify_metadata for video ${v.id}:`, e.message);
            apifyMeta = {};
          }
        }
        
        // Extract creator username
        let creatorUsername = v.apify_author_username;
        if (!creatorUsername && apifyMeta) {
          // Check Instagram fields first (ownerUsername), then TikTok fields
          creatorUsername = apifyMeta.ownerUsername ||  // Instagram Apify format
                           apifyMeta.ownerFullName ||   // Instagram full name (fallback)
                           apifyMeta.authorMeta?.name || 
                           apifyMeta.authorMeta?.uniqueId || 
                           apifyMeta.username || 
                           null;
        }
        
        // Extract hashtags
        let hashtags = v.apify_hashtags || [];
        if (Array.isArray(hashtags) && hashtags.length === 0 && apifyMeta) {
          if (Array.isArray(apifyMeta.hashtags)) {
            hashtags = apifyMeta.hashtags;
          } else if (apifyMeta.hashtags_ig && Array.isArray(apifyMeta.hashtags_ig)) {
            hashtags = apifyMeta.hashtags_ig;
          } else if (apifyMeta.text) {
            // Extract from text field
            const hashtagMatches = apifyMeta.text.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
            if (hashtagMatches) {
              hashtags = hashtagMatches.map(tag => tag.replace('#', '').trim()).filter(Boolean);
            }
          }
        }
        
        // Extract posted date
        let postedDate = v.apify_posted_date ? new Date(v.apify_posted_date) : null;
        if (!postedDate && apifyMeta) {
          if (apifyMeta.createTimeISO) {
            postedDate = new Date(apifyMeta.createTimeISO);
          } else if (apifyMeta.createTime) {
            postedDate = new Date(apifyMeta.createTime * 1000);
          }
        }
        
        // Build apifyMetadata structure matching what Gemini analysis produces
        const apifyData = {
          // Creator info
          authorUsername: creatorUsername,
          authorMeta: apifyMeta?.authorMeta || null,
          // Hashtags
          hashtags: hashtags,
          // Text/caption
          text: apifyMeta?.text || apifyMeta?.caption || v.apify_caption || '',
          caption: apifyMeta?.caption || apifyMeta?.text || v.apify_caption || '',
          // Music
          musicMeta: apifyMeta?.musicMeta || null,
          // Date
          postedDate: postedDate,
          // Engagement metrics - Check TikTok fields first, then Instagram fields
          likes: apifyMeta?.diggCount || apifyMeta?.likeCount || apifyMeta?.likesCount || apifyMeta?.likes || apifyMeta?.like_count || apifyMeta?.likes_count || apifyMeta?.edge_media_preview_like?.count || v.apify_likes || 0,
          comments: apifyMeta?.commentCount || apifyMeta?.commentsCount || apifyMeta?.comments || apifyMeta?.comment_count || apifyMeta?.comments_count || apifyMeta?.edge_media_to_comment?.count || v.apify_comments || 0,
          shares: apifyMeta?.shareCount || apifyMeta?.shares || apifyMeta?.share_count || apifyMeta?.shares_count || v.apify_shares || 0,
          views: apifyMeta?.playCount || apifyMeta?.videoPlayCount || apifyMeta?.videoViewCount || apifyMeta?.viewCount || apifyMeta?.views || apifyMeta?.view_count || apifyMeta?.views_count || apifyMeta?.video_view_count || apifyMeta?.edge_media_preview?.count || v.apify_views || 0
        };
        
        return {
          sourceUrl: v.source_url,
          platform: v.platform,
          videoUrl: v.video_url,
          // Gemini analysis fields
          visualDescription: v.visual_description || '',
          textOverlayDescription: v.text_overlay_description || '',
          audioDescription: v.audio_description || '',
          mostDistinctThing: v.most_distinct_thing || '',
          // Apify metadata (structured)
          apifyMetadata: apifyData,
          // Full raw Apify response
          rawApifyMetadata: apifyMeta
        };
      });
      
      console.log(`  ✅ Mapped ${videoAnalyses.length} library videos with Gemini analysis and Apify metadata`);
    } else {
      // Normal flow: Download with Apify and analyze with Gemini
      console.log(`\n🚀 Starting Trend Spotter processing for ${urls.length} URLs...`);
      
      let urlsToProcess = urls;
      if (!returnAnalysesOnly) {
        // Check for existing videos and skip duplicates
        const finalUserId = userId || 'act_1000000000000001';
        existingUrls = await checkExistingVideos(urls, finalUserId);
        if (existingUrls.size > 0) {
          console.log(`\n⏭️  Skipping ${existingUrls.size} duplicate URL(s) that already exist in library:`);
          existingUrls.forEach(url => {
            console.log(`   - ${url.substring(0, 80)}${url.length > 80 ? '...' : ''}`);
          });
        }
        urlsToProcess = urls.filter(url => !existingUrls.has(url));
        if (urlsToProcess.length === 0) {
          console.log(`\n✅ All URLs already exist in library. Nothing to process.`);
          return {
            success: true,
            skipped: urls.length,
            libraryCount: 0,
            failedCount: 0
          };
        }
        console.log(`\n📝 Processing ${urlsToProcess.length} new URL(s) (${existingUrls.size} skipped)...`);
      }
      
      // Step 1: Download videos with Apify
      const apifyResultsRaw = await downloadVideosWithApify(urlsToProcess);
      const apifyResults = apifyResultsRaw.filter(r => r !== null);
      if (apifyResultsRaw.length > apifyResults.length) {
        console.log(`\n⚠️  ${apifyResultsRaw.length - apifyResults.length} URL(s) had no matching Apify result (skipped to avoid wrong row update)`);
      }
      
      if (apifyResults.length === 0) {
        throw new Error('No videos were successfully downloaded from Apify');
      }
      
      console.log(`\n✅ Downloaded ${apifyResults.length} videos`);
      
      // Step 2: Analyze each video with Gemini (parallelized in batches)
      console.log(`\n🔍 Analyzing videos with Gemini (parallel processing in batches of 10)...`);
      
      const geminiBatchSize = 10;
      
      // Process videos in batches
      for (let i = 0; i < apifyResults.length; i += geminiBatchSize) {
        const batch = apifyResults.slice(i, i + geminiBatchSize);
        const batchNumber = Math.floor(i / geminiBatchSize) + 1;
        const totalBatches = Math.ceil(apifyResults.length / geminiBatchSize);
        
        console.log(`\n  Processing Gemini batch ${batchNumber}/${totalBatches} (${batch.length} videos in parallel)...`);
        
        // Process all videos in the batch in parallel
        const analysisPromises = batch.map(async (result, batchIndex) => {
          const globalIndex = i + batchIndex;
          try {
            console.log(`    [${globalIndex + 1}/${apifyResults.length}] Starting analysis for ${result.platform} video...`);
            
            // Download video to temp file
            const fileName = `video_${globalIndex}_${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`;
            const filePath = path.join(TEMP_DIR, fileName);
            
            console.log(`      📥 Downloading video to temp file...`);
            await downloadFile(result.videoUrl, filePath);
            
            // Upload to S3 for both Instagram and TikTok (permanent storage; Apify URLs can expire or be inconsistent)
            let finalVideoUrl = result.videoUrl;
            if (result.platform === 'instagram') {
              try {
                console.log(`      ☁️  Uploading Instagram video to S3 (Apify returns CDN URLs that expire)...`);
                const s3Key = `trend-spotter/instagram/${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`;
                finalVideoUrl = await uploadToS3(filePath, s3Key);
                console.log(`      ✅ Video uploaded to S3: ${finalVideoUrl.substring(0, 60)}...`);
              } catch (s3Error) {
                console.warn(`      ⚠️  Failed to upload to S3, using original URL: ${s3Error.message}`);
              }
            } else if (result.platform === 'tiktok') {
              try {
                console.log(`      ☁️  Uploading TikTok video to S3...`);
                const s3Key = `trend-spotter/tiktok/${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`;
                finalVideoUrl = await uploadToS3(filePath, s3Key);
                console.log(`      ✅ Video uploaded to S3: ${finalVideoUrl.substring(0, 60)}...`);
              } catch (s3Error) {
                console.warn(`      ⚠️  Failed to upload to S3, using original URL: ${s3Error.message}`);
              }
            }
            
            // Analyze with Gemini
            const analysisText = await analyzeAssetWithGemini(filePath, 'Video');
            const sections = parseGeminiResponse(analysisText);
            
            // Extract useful metadata from Apify result
            // Handle nested metadata structures (TikTok/Instagram may have different formats)
            let apifyMetadata = result.metadata || {};
            
            // For TikTok, metadata might be in itemInfo.itemStruct or directly in the item
            if (result.metadata?.itemInfo?.itemStruct) {
              apifyMetadata = { ...apifyMetadata, ...result.metadata.itemInfo.itemStruct };
              if (result.metadata.itemInfo.itemStruct.author) {
                apifyMetadata.authorMeta = result.metadata.itemInfo.itemStruct.author;
              }
            }
            
            // Also check if there's a direct itemData structure
            if (result.metadata?.itemData) {
              apifyMetadata = { ...apifyMetadata, ...result.metadata.itemData };
            }
            
            // Log the full metadata structure for debugging (first time only)
            if (globalIndex === 0) {
              console.log(`      🔍 Full metadata keys: ${Object.keys(apifyMetadata).join(', ')}`);
              console.log(`      🔍 Full metadata structure (first item):`, JSON.stringify(apifyMetadata, null, 2).substring(0, 500));
            }
            
            // Log available date fields for debugging
            const dateFields = Object.keys(apifyMetadata).filter(k => 
              k.toLowerCase().includes('time') || 
              k.toLowerCase().includes('date') || 
              k.toLowerCase().includes('created') ||
              k.toLowerCase().includes('taken') ||
              k.toLowerCase().includes('publish') ||
              k.toLowerCase().includes('upload')
            );
            if (dateFields.length > 0) {
              console.log(`      📅 Date fields found: ${dateFields.join(', ')}`);
              dateFields.forEach(field => {
                const value = apifyMetadata[field];
                console.log(`         ${field}: ${value} (type: ${typeof value}, isNaN: ${isNaN(value)})`);
              });
            } else {
              console.log(`      ⚠️  No date fields found in metadata`);
            }
            
            // Extract creator username from URL if not in metadata
            // Check Instagram fields first (ownerUsername), then TikTok fields, then fallback
            let creatorUsername = null;
            if (apifyMetadata.ownerUsername) {
              creatorUsername = apifyMetadata.ownerUsername;  // Instagram Apify format
            } else if (apifyMetadata.ownerFullName) {
              creatorUsername = apifyMetadata.ownerFullName;  // Instagram full name (fallback)
            } else if (apifyMetadata.authorMeta?.uniqueId) {
              creatorUsername = apifyMetadata.authorMeta.uniqueId;  // TikTok
            } else if (apifyMetadata.authorMeta?.name) {
              creatorUsername = apifyMetadata.authorMeta.name;  // TikTok
            } else if (apifyMetadata.author?.username) {
              creatorUsername = apifyMetadata.author.username;
            } else if (apifyMetadata.username) {
              creatorUsername = apifyMetadata.username;
            } else {
              // Extract from URL
              const urlMatch = result.sourceUrl.match(/@([^\/\?]+)/);
              if (urlMatch) {
                creatorUsername = urlMatch[1];
              }
            }
            
            // Extract hashtags - handle both string arrays and object arrays
            let hashtags = [];
            if (apifyMetadata.hashtags) {
              if (Array.isArray(apifyMetadata.hashtags)) {
                hashtags = apifyMetadata.hashtags.map(tag => {
                  if (typeof tag === 'string') return tag.replace('#', '');
                  if (tag && typeof tag === 'object' && tag.name) return tag.name;
                  if (tag && typeof tag === 'object' && tag.id) return tag.id;
                  return String(tag);
                }).filter(Boolean);
              }
            }
            
            // If no hashtags found, extract from text field (hashtags start with #)
            if (hashtags.length === 0 && apifyMetadata.text) {
              const text = apifyMetadata.text || apifyMetadata.caption || '';
              // Match hashtags: # followed by alphanumeric characters, underscores, or emojis
              const hashtagMatches = text.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
              if (hashtagMatches) {
                hashtags = hashtagMatches.map(tag => tag.replace('#', '').trim()).filter(Boolean);
              }
            }
            
            // Remove duplicates
            hashtags = [...new Set(hashtags)];
            
            // Extract date - check multiple possible fields in order of preference
            let postedDate = null;
            
            // Helper function to safely convert to Date
            const safeDate = (value) => {
              if (value === null || value === undefined) return null;
              if (typeof value === 'number') {
                // If it's a timestamp in seconds (10 digits), convert to milliseconds
                if (value.toString().length === 10) {
                  return new Date(value * 1000);
                }
                // If it's already in milliseconds (13 digits), use as is
                return new Date(value);
              }
              if (typeof value === 'string') {
                const parsed = new Date(value);
                return isNaN(parsed.getTime()) ? null : parsed;
              }
              return null;
            };
            
            // Try all possible date fields in order of likelihood
            // Prioritize ISO date strings as they're most reliable
            const dateFieldCandidates = [
              'createTimeISO', 'create_time_iso', 'createdAtISO', 'created_at_iso', // ISO format dates (highest priority)
              'createTime', 'create_time', 'createTimestamp', 'create_timestamp',
              'timestamp', 'time', 'date',
              'takenAt', 'taken_at', 'takenAtTimestamp', 'taken_at_timestamp',
              'createdAt', 'created_at', 'createdTime', 'created_time',
              'createdTimestamp', 'created_timestamp',
              'publishTime', 'publish_time', 'publishedAt', 'published_at',
              'uploadTime', 'upload_time', 'uploadedAt', 'uploaded_at',
              'postTime', 'post_time', 'postedAt', 'posted_at'
            ];
            
            for (const field of dateFieldCandidates) {
              if (apifyMetadata[field] !== undefined && apifyMetadata[field] !== null) {
                const date = safeDate(apifyMetadata[field]);
                if (date && !isNaN(date.getTime())) {
                  postedDate = date;
                  console.log(`      ✅ Found date in field "${field}": ${postedDate.toISOString()}`);
                  break;
                }
              }
            }
            
            // If still no date, try nested structures
            if (!postedDate) {
              // Check authorMeta for TikTok
              if (apifyMetadata.authorMeta?.createTime) {
                postedDate = safeDate(apifyMetadata.authorMeta.createTime);
              } else if (apifyMetadata.authorMeta?.create_time) {
                postedDate = safeDate(apifyMetadata.authorMeta.create_time);
              }
            }
            
            // Debug: log if no date found
            if (!postedDate) {
              console.log(`      ⚠️  No valid date found. Checked fields: ${dateFieldCandidates.join(', ')}`);
              console.log(`      ⚠️  All metadata keys: ${Object.keys(apifyMetadata).join(', ')}`);
            }
            
            const apifyData = {
              // Creator info
              authorUsername: creatorUsername,
              authorMeta: apifyMetadata.authorMeta || null,
              // Hashtags (normalized to string array)
              hashtags: hashtags,
              // Text/caption
              text: apifyMetadata.text || apifyMetadata.caption || '',
              caption: apifyMetadata.caption || apifyMetadata.text || '',
              // Music
              musicMeta: apifyMetadata.musicMeta || null,
              // Date
              postedDate: postedDate,
              // Engagement metrics - Check TikTok fields first, then Instagram fields
              likes: apifyMetadata.diggCount || apifyMetadata.likeCount || apifyMetadata.likesCount || apifyMetadata.likes || apifyMetadata.like_count || apifyMetadata.likes_count || apifyMetadata.edge_media_preview_like?.count || 0,
              comments: apifyMetadata.commentCount || apifyMetadata.commentsCount || apifyMetadata.comments || apifyMetadata.comment_count || apifyMetadata.comments_count || apifyMetadata.edge_media_to_comment?.count || 0,
              shares: apifyMetadata.shareCount || apifyMetadata.shares || apifyMetadata.share_count || apifyMetadata.shares_count || 0,
              views: apifyMetadata.playCount || apifyMetadata.videoPlayCount || apifyMetadata.videoViewCount || apifyMetadata.viewCount || apifyMetadata.views || apifyMetadata.view_count || apifyMetadata.views_count || apifyMetadata.video_view_count || apifyMetadata.edge_media_preview?.count || 0
            };
            
            const analysis = {
              sourceUrl: result.sourceUrl,
              platform: result.platform,
              videoUrl: finalVideoUrl,
              ...sections,
              apifyMetadata: apifyData,
              rawApifyMetadata: result.metadata // Store the FULL raw Apify response
            };
            
            console.log(`      ✅ Analysis complete for video ${globalIndex + 1}`);
            
            // Clean up temp file
            await fs.remove(filePath);
            
            return analysis;
          } catch (error) {
            console.error(`      ❌ Error analyzing video ${globalIndex + 1}: ${error.message}`);
            return null;
          }
        });
        
        // Wait for batch to complete
        const batchResults = await Promise.all(analysisPromises);
        
        // Filter out null results and add to videoAnalyses
        const validResults = batchResults.filter(result => result !== null);
        videoAnalyses.push(...validResults);
        
        console.log(`  ✅ Batch ${batchNumber} complete: ${validResults.length}/${batch.length} videos analyzed`);
      }
    }
    
    if (videoAnalyses.length === 0) {
      throw new Error('No videos were successfully analyzed');
    }
    
    console.log(`\n✅ Analyzed ${videoAnalyses.length} videos`);
    
    // Return only analyses (for refresh script: no DB writes)
    if (returnAnalysesOnly) {
      return { success: true, videoAnalyses };
    }
    
      // If adding to library, save videos and return
      if (addToLibrary) {
        console.log(`\n💾 Saving ${videoAnalyses.length} videos to library...`);
        console.log(`   Using userId: ${userId || 'act_1000000000000001'} ${!userId ? '(hardcoded fallback)' : ''}`);
        let savedCount = 0;
        let failedCount = 0;
        const libraryVideoIds = [];
        for (const analysis of videoAnalyses) {
          try {
            const id = await saveVideoToLibrary(analysis, userId, shouldHide);
            if (id != null) libraryVideoIds.push(id);
            savedCount++;
            console.log(`      ✅ Saved video: ${analysis.sourceUrl.substring(0, 60)}...`);
          } catch (error) {
            failedCount++;
            console.error(`      ❌ Failed to save video ${analysis.sourceUrl}:`, error.message);
            console.error(`      Error details:`, error);
          }
        }
        console.log(`\n✅ Saved ${savedCount} videos to library${failedCount > 0 ? `, ${failedCount} failed` : ''}${existingUrls.size > 0 ? `, ${existingUrls.size} skipped (duplicates)` : ''}`);
        return {
          success: true,
          libraryCount: savedCount,
          failedCount: failedCount,
          skipped: existingUrls.size,
          libraryVideoIds
        };
      }
    
    // Step 3: Generate trend template from common elements
    console.log(`\n📝 Generating trend template from common elements...`);
    const trendTemplate = await generateTrendTemplate(videoAnalyses);
    
    // Step 4: Save to database
    console.log(`\n💾 Saving to database...`);
    const templateId = await saveTrendTemplate(trendTemplate, urls, videoAnalyses, userId, customTrendName);
    
    console.log(`\n✅ Trend template created with ID: ${templateId}`);
    
    return {
      success: true,
      templateId,
      template: trendTemplate,
      videoCount: videoAnalyses.length,
      skipped: existingUrls.size
    };
    
  } catch (error) {
    console.error(`\n❌ Error in processTrendSpotterUrls: ${error.message}`);
    throw error;
  }
}

/**
 * Generate trend template using LLM with new structure
 */
async function generateTrendTemplate(videoAnalyses) {
  // Initialize Claude
  const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY
  });
  
  // Helper function to sanitize strings for JSON (remove control characters, escape issues)
  const sanitizeString = (str) => {
    if (!str) return '';
    return String(str)
      .replace(/[\x00-\x1F\x7F]/g, '') // Remove control characters
      .replace(/\r\n/g, ' ') // Replace newlines with spaces
      .replace(/\n/g, ' ')
      .replace(/\r/g, ' ')
      .trim()
      .substring(0, 2000); // Limit length to prevent issues
  };
  
  // Format video data for the prompt - combine AI analysis with Apify metadata
  const formattedVideoData = videoAnalyses.map((analysis, index) => ({
    video: index + 1,
    // AI Analysis (visual, text overlay, audio, distinct elements)
    aiAnalysis: {
      visual: sanitizeString(analysis.visualDescription),
      textOverlay: sanitizeString(analysis.textOverlayDescription),
      audio: sanitizeString(analysis.audioDescription),
      mostDistinct: sanitizeString(analysis.mostDistinctThing)
    },
    // Apify Metadata (engagement, creator, hashtags, caption, music, date)
    // Include full musicMeta object with all fields (musicName, musicAuthor, musicOriginal, etc.)
    apifyMetadata: {
      creator: sanitizeString(analysis.apifyMetadata?.authorUsername),
      authorMeta: analysis.apifyMetadata?.authorMeta || null, // Full author metadata
      hashtags: Array.isArray(analysis.apifyMetadata?.hashtags) 
        ? analysis.apifyMetadata.hashtags.map(h => sanitizeString(String(h))).filter(Boolean)
        : [],
      caption: sanitizeString(analysis.apifyMetadata?.caption || analysis.apifyMetadata?.text),
      // Pass entire musicMeta object with all fields (musicName, musicAuthor, musicOriginal, etc.)
      musicMeta: analysis.apifyMetadata?.musicMeta ? {
        musicName: sanitizeString(analysis.apifyMetadata.musicMeta.musicName || analysis.apifyMetadata.musicMeta.name),
        musicAuthor: sanitizeString(analysis.apifyMetadata.musicMeta.musicAuthor || analysis.apifyMetadata.musicMeta.authorName),
        musicOriginal: analysis.apifyMetadata.musicMeta.musicOriginal || analysis.apifyMetadata.musicMeta.original || false,
        // Include any other music-related fields
        ...(analysis.apifyMetadata.musicMeta.id && { musicId: String(analysis.apifyMetadata.musicMeta.id) }),
        ...(analysis.apifyMetadata.musicMeta.duration && { duration: analysis.apifyMetadata.musicMeta.duration }),
        ...(analysis.apifyMetadata.musicMeta.album && { album: sanitizeString(analysis.apifyMetadata.musicMeta.album) }),
        ...(analysis.apifyMetadata.musicMeta.coverUrl && { coverUrl: sanitizeString(analysis.apifyMetadata.musicMeta.coverUrl) })
      } : null,
      views: analysis.apifyMetadata?.views || 0,
      likes: analysis.apifyMetadata?.likes || 0,
      comments: analysis.apifyMetadata?.comments || 0,
      shares: analysis.apifyMetadata?.shares || 0,
      postedDate: analysis.apifyMetadata?.postedDate ? new Date(analysis.apifyMetadata.postedDate).toISOString() : null
    },
    platform: analysis.platform || 'unknown',
    sourceUrl: analysis.sourceUrl || ''
  }));
  
  const prompt = `You are a social media content strategist that specializes in finding trends that your clients can replicate. Your task is to analyze provided video data and extract the CORE, REPLICABLE PATTERN, outputting the results as a concise JSON object.

VIDEO DATA:
Each video includes:
- AI Analysis: visual description, text overlay description, audio description, and most distinct element
- Apify Metadata: creator info (including full authorMeta), hashtags, caption, full music metadata (musicName, musicAuthor, musicOriginal, and all other music fields), engagement metrics (views, likes, comments, shares), and posted date

${JSON.stringify(formattedVideoData, null, 2)}

Output a JSON object matching this EXACT structure. Be concise.

{
  "name": "The most straight-forward consistent part of the trend. Example: 'Boss just started following you on social'",
  "trendSummary": "Maximum 2 short sentences, but default to the shortest possible phrasing. Write in simple, directive language describing the repeatable pattern. Prefer a 1-sentence structure like: '[WHO] does [BEFORE] then [AFTER]. Key constraint: [POSE/LOCATION/TIMING].' Avoid explaining 'why it works' or giving rationale.",
  "hook": {
    "visual": "Brief description of the first consistent visual element/action. Example: 'Employee looking at phone'",
    "text_overlay": "Exact or templated text overlay for the hook scene. Example: 'POV: your boss just started following'",
    "sound": "Specific sound cue/VO line if consistent, otherwise leave blank (\\\"\\\")."
  },
  "trendElements": ["Select all that apply from this exact list only: trending sound, single shot, single creator, faceless, skit, b-roll montage, green screen, dance trend, transition, filter/effect, format"],
  "sound": {
    "tiktok_audio_name": "Exact audio file name used in TikTok examples, if the videos consistently use the same track. Otherwise return ''.",
    "instagram_audio_name": "Exact audio file name used in Instagram examples, if the videos consistently use the same track. Otherwise return ''."
  },
  "template": {
    "visual": "Describe the core visual elements that make the trend recognizable and repeatable. Be concrete and specific about shot layout, sequence, subject movement, pose changes, screen composition, and any on-screen text placement. Do not give a vague abstract pattern.",
    "text_overlay": "The repeatable consistent text overlay structure with [VARIABLES]. Example: 'Love [Task]' repeated with each cut",
    "sound": "The repeatable consistent sound structure/timing with [VARIABLES]. Example: 'M.I.A. Paper Planes on every visual change'"
  },
  "optimizationCues": {
    "suggestedCaptions": ["Three examples of highly successful, common caption structures or themes.", "Example 1: 'POV: My performance review is tomorrow'", "Example 2: 'Time to show the boss what a hard worker I am'"],
    "keyHashtags": "Comma-separated list of hashtags that appear in MORE THAN 1 video. Only include hashtags that repeat across at least 2 videos. If no hashtags repeat, return an empty string (\\\"\\\"). Do not include generic filler (e.g., #fyp, #viral) unless it repeats across 2+ videos."
  },
  "howToUse": "1 sentence that helps a brand translate the trend into an idea for how to use it on their social account. Be specific enough so a brand could implement it right away.",
  "whyItWorks": "Comma-separated values explaining the core appeal to the audience. Examples: 'relatable, humor, irony, curiosity'",
  "difficultyToCreate": {
    "score": "Number 1-5 (1=Easy, 5=Hard)",
    "requirements": ["List of resources/skills needed for production. Examples: 'External location shoot', '2 actors', 'CapCut transition skill'"]
  }
}

RULES:
1. **Primary Categorization:** 'trendElements' is the PRIMARY way to categorize. It must return an array and may include multiple values, but only from this exact set: 'trending sound', 'single shot', 'single creator', 'faceless', 'skit', 'b-roll montage', 'green screen', 'dance trend', 'transition', 'filter/effect', 'format'.
2. **Sound Object:** Always include the top-level 'sound' object. Only populate tiktok_audio_name and/or instagram_audio_name when the videos consistently use the same track on that platform. Otherwise return empty strings.
3. **Completeness:** All top-level keys in the JSON structure MUST be present.
4. **Hook & Template Fields:** Only populate fields where the element is consistently a core part of the trend. Use empty strings ("") for inconsistent fields.
5. **Trend Summary:** Must be no more than 2 sentences and as short/simple as possible. Prefer 1 sentence.
6. **How To Use:** Must be exactly 1 sentence and help a brand imagine a practical use case for the trend.
7. **Template Visual:** 'template.visual' must describe the recognizable execution in concrete terms, not a generic summary.
8. **keyHashtags:** Must be a comma-separated string containing ONLY hashtags that appear in at least 2 videos; if none repeat, return "".
9. **Output:** Return ONLY valid JSON. No markdown, no explanations, no commentary.

Return ONLY the JSON object, no other text.`;

  try {
    const message = await anthropic.messages.create({
      model: "claude-opus-4-5-20251101",
      max_tokens: 16384,
      messages: [{
        role: "user",
        content: prompt
      }]
    });
    
    // Handle response structure - regular Claude response
    let text = '';
    if (message.content && message.content.length > 0) {
      // Get text content directly
      if (message.content[0].text) {
        text = message.content[0].text;
      } else if (message.content[0].type === 'text') {
        text = message.content[0].text || '';
      }
    }

    if (!text) {
      console.error('No text content found in response:', JSON.stringify(message.content, null, 2));
      throw new Error('No text content in AI response');
    }
    
    // Clean up JSON if wrapped in markdown
    text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    
    // Try to extract JSON if there's extra text around it
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      text = jsonMatch[0];
    }
    
    // Try to fix common JSON issues
    // Remove trailing commas before closing braces/brackets
    text = text.replace(/,(\s*[}\]])/g, '$1');
    
    // Log the text for debugging if parsing fails
    let template;
    try {
      template = JSON.parse(text);
    } catch (parseError) {
      console.error('JSON parsing error:', parseError.message);
      console.error('JSON text (first 500 chars):', text.substring(0, 500));
      console.error('JSON text (around error position):', text.substring(Math.max(0, parseError.message.match(/position (\d+)/)?.[1] - 100 || 0), (parseError.message.match(/position (\d+)/)?.[1] || 0) + 100));
      
      // Try to fix common issues and retry
      // Escape unescaped quotes in strings (basic attempt)
      try {
        // Remove any control characters that might break JSON
        text = text.replace(/[\x00-\x1F\x7F]/g, '');
        template = JSON.parse(text);
      } catch (retryError) {
        throw parseError; // Throw original error
      }
    }
    
    return template;
  } catch (error) {
    console.error('Error generating trend template:', error.message);
    console.error('Full error:', error);
    // Return a basic template if LLM fails
    return {
      name: 'Trend Analysis',
      trendSummary: '',
      trendElements: ['format'],
      hook: { visual: '', text_overlay: '', sound: '' },
      sound: { tiktok_audio_name: '', instagram_audio_name: '' },
      trendType: 'format',
      trendAnchor: { type: 'format', format: 'Various patterns' },
      template: { visual: '', text_overlay: '', sound: '' },
      optimizationCues: { suggestedCaptions: [], keyHashtags: '' },
      howToUse: '',
      whyItWorks: 'To be determined',
      difficultyToCreate: { score: 3, requirements: [] }
    };
  }
}

/**
 * Save trend template to database
 */
async function saveTrendTemplate(template, sourceUrls, videoAnalyses, userId, customTrendName = null) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    // Map LLM response to DB structure (supports both legacy and new MASTER DOC schema)
    const trendName = customTrendName || template.name || 'Untitled Trend';
    const trendSummary = template.trendSummary || null;
    const trendElements = Array.isArray(template.trendElements) ? template.trendElements : null;
    const howToUse = template.howToUse || null;
    const hook = template.hook || { visual: '', text_overlay: '', sound: '' };
    const templateStructure = template.template || { visual: '', text_overlay: '', sound: '' };
    const soundTop = template.sound || {};
    let trendType = template.trendType;
    if (!trendType && Array.isArray(trendElements)) {
      if (trendElements.includes('trending sound')) trendType = 'sound';
      else if (trendElements.includes('filter/effect')) trendType = 'filter';
      else if (trendElements.includes('transition')) trendType = 'transition';
      else trendType = 'format';
    }
    trendType = trendType || 'format';
    const trendAnchor = template.trendAnchor || { type: trendType, sound: soundTop };
    const optimizationCues = template.optimizationCues || { suggestedCaptions: [], keyHashtags: '' };
    const whyItWorks = template.whyItWorks || '';
    const difficultyToCreate = template.difficultyToCreate || { score: 3, requirements: [] };
    
    const templateResult = await client.query(`
      INSERT INTO t_trend_spotter_templates (
        user_id, trend_name, trend_summary, trend_elements, how_to_use, source_urls, video_count, status,
        hook, trend_type, trend_anchor, template, optimization_cues,
        why_it_works, difficulty_to_create
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING id
    `, [
      userId,
      trendName,
      trendSummary,
      trendElements ? JSON.stringify(trendElements) : null,
      howToUse,
      sourceUrls,
      videoAnalyses.length,
      'pending',
      JSON.stringify(hook),
      trendType,
      JSON.stringify(trendAnchor),
      JSON.stringify(templateStructure),
      JSON.stringify(optimizationCues),
      whyItWorks,
      JSON.stringify(difficultyToCreate)
    ]);
    
    const templateId = templateResult.rows[0].id;
    
    // Insert video analyses
    for (const analysis of videoAnalyses) {
      const apifyMeta = analysis.apifyMetadata || {};
      const musicMeta = apifyMeta.musicMeta || {};
      
      await client.query(`
        INSERT INTO t_trend_spotter_videos (
          template_id, source_url, platform, video_url,
          visual_description, text_overlay_description,
          audio_description, most_distinct_thing,
          apify_hashtags, apify_caption, apify_music_name, apify_music_author,
          apify_author_username, apify_likes, apify_comments, apify_shares, apify_views,
          apify_metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      `, [
        templateId,
        analysis.sourceUrl,
        analysis.platform,
        analysis.videoUrl,
        analysis.visualDescription,
        analysis.textOverlayDescription,
        analysis.audioDescription,
        analysis.mostDistinctThing,
        Array.isArray(apifyMeta.hashtags) ? apifyMeta.hashtags : (apifyMeta.hashtags_ig || []),
        apifyMeta.caption || apifyMeta.text || null,
        musicMeta.musicName || musicMeta.name || null,
        musicMeta.musicAuthor || musicMeta.authorName || null,
        apifyMeta.authorMeta?.name || apifyMeta.authorMeta?.uniqueId || null,
        apifyMeta.likes || 0,
        apifyMeta.comments || 0,
        apifyMeta.shares || 0,
        apifyMeta.views || 0,
        JSON.stringify(apifyMeta) // Store full metadata as JSONB
      ]);
    }
    
    // Link library videos to this trend (if videos are from library)
    // Match by source_url to find videos in t_trend_spotter_library
    for (const analysis of videoAnalyses) {
      // Find library video by source_url and user_id
      const libraryVideo = await client.query(
        'SELECT id FROM t_trend_spotter_library WHERE source_url = $1 AND user_id = $2',
        [analysis.sourceUrl, userId]
      );
      
      if (libraryVideo.rows.length > 0) {
        const videoId = libraryVideo.rows[0].id;
        
        // Insert into junction table
        await client.query(
          'INSERT INTO t_video_trends (video_id, trend_id) VALUES ($1, $2) ON CONFLICT (video_id, trend_id) DO NOTHING',
          [videoId, templateId]
        );
        
        // Update legacy trend_id column if it's null
        await client.query(
          `UPDATE t_trend_spotter_library 
           SET trend_id = COALESCE(trend_id, $1) 
           WHERE id = $2 AND trend_id IS NULL`,
          [templateId, videoId]
        );
      }
    }
    
    await client.query('COMMIT');
    
    // Slack notification is sent only when trend is approved (see trendSpotter approve endpoint)

    return templateId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Main execution
if (require.main === module) {
  const urls = process.argv.slice(2);
  
  if (urls.length === 0) {
    console.error('Usage: node process-trend-spotter-urls.js <url1> <url2> ...');
    process.exit(1);
  }
  
  processTrendSpotterUrls(urls)
    .then(result => {
      console.log('\n✅ Success!', JSON.stringify(result, null, 2));
      process.exit(0);
    })
    .catch(error => {
      console.error('\n❌ Error:', error.message);
      process.exit(1);
    });
}

module.exports = { processTrendSpotterUrls, downloadVideosWithApify, buildUpdateRowFromAnalysis };

