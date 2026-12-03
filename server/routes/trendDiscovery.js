const express = require('express');
const router = express.Router();
const { exec } = require('child_process');
const path = require('path');
const { promisify } = require('util');
const { ApifyClient } = require('apify-client');

const execAsync = promisify(exec);

// Initialize Apify client
const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

/**
 * POST /api/trend-discovery/search
 * Execute TikTok scraper script to get trending phrases for a keyword
 */
router.post('/search', async (req, res) => {
  try {
    const { keyword, count = 20 } = req.body;

    if (!keyword || typeof keyword !== 'string' || keyword.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Keyword is required and must be a non-empty string'
      });
    }

    // Validate count
    const resultCount = parseInt(count, 10);
    if (isNaN(resultCount) || resultCount < 1 || resultCount > 50) {
      return res.status(400).json({
        success: false,
        error: 'Count must be a number between 1 and 50'
      });
    }

    console.log(`🔍 Executing TikTok scraper for keyword: "${keyword}" with count: ${resultCount}`);

    // Path to the scraper script
    const scriptPath = path.join(__dirname, '../../scripts/tiktok-search-scraper.js');
    
    // Build command: node script.js "keyword" --preview --count=N
    const command = `node "${scriptPath}" "${keyword.trim()}" --preview --count=${resultCount}`;

    // Execute the script with a timeout (30 seconds)
    let stdout = '';
    let stderr = '';
    let exitCode = 0;
    
    try {
      const result = await execAsync(command, {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024 // 10MB buffer
      });
      stdout = result.stdout || '';
      stderr = result.stderr || '';
      exitCode = 0;
    } catch (execError) {
      // If the command failed, stderr might be in the error object
      stdout = execError.stdout || '';
      stderr = execError.stderr || execError.message || '';
      exitCode = execError.code || 1;
      
      // Check if it's a Playwright browser installation issue
      const fullError = (stdout + stderr).toLowerCase();
      if (fullError.includes('executable doesn\'t exist') || fullError.includes('playwright install')) {
        return res.status(500).json({
          success: false,
          error: 'Playwright browsers not installed',
          message: 'Please run: npx playwright install chromium',
          details: stderr || stdout
        });
      }
      
      // Log the error for debugging
      console.error('Script execution error:', {
        exitCode,
        stdoutLength: stdout.length,
        stderrLength: stderr.length,
        stderrPreview: stderr.substring(0, 200),
        stdoutPreview: stdout.substring(0, 200)
      });
      
      // If there's stderr but no stdout, the script likely failed
      if (stderr && !stdout) {
        return res.status(500).json({
          success: false,
          error: 'Script execution failed',
          message: stderr.substring(0, 500)
        });
      }
      
      // If we have stdout, continue parsing (script might have output before error)
      if (!stdout) {
        return res.status(500).json({
          success: false,
          error: 'Script execution failed',
          message: stderr || execError.message
        });
      }
    }
    
    // Debug: Log raw output info
    console.log('Script output info:', {
      stdoutLength: stdout.length,
      stderrLength: stderr.length,
      exitCode,
      hasSearchResults: stdout.includes('✅ Search results:'),
      stdoutPreview: stdout.substring(0, 300)
    });

    // Parse the output - the script outputs JSON at the end
    // We need to extract the JSON from stdout
    let jsonData = null;
    try {
      // The script outputs the JSON after "✅ Search results:"
      // Look for the JSON object that starts after this marker
      const searchResultsMarker = '✅ Search results:';
      const markerIndex = stdout.indexOf(searchResultsMarker);
      
      if (markerIndex !== -1) {
        // Extract everything after the marker
        const jsonString = stdout.substring(markerIndex + searchResultsMarker.length).trim();
        
        // Try to parse the JSON
        // It might be on a single line or multiple lines
        try {
          jsonData = JSON.parse(jsonString);
        } catch (e) {
          // If parsing fails, try to extract just the JSON object
          // Look for the first { and last } in the remaining string
          const firstBrace = jsonString.indexOf('{');
          const lastBrace = jsonString.lastIndexOf('}');
          
          if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
            const extractedJson = jsonString.substring(firstBrace, lastBrace + 1);
            jsonData = JSON.parse(extractedJson);
          } else {
            throw new Error('Could not find JSON object in output');
          }
        }
      } else {
        // Fallback: try to find any JSON object in the output
        const jsonRegex = /\{[\s\S]*\}/;
        const match = stdout.match(jsonRegex);
        if (match) {
          jsonData = JSON.parse(match[0]);
        } else {
          // If no JSON found and script failed, check if it's an error case
          if (exitCode !== 0) {
            // Try to extract error message from stderr or stdout
            const errorMsg = stderr || stdout;
            throw new Error(`Script failed with exit code ${exitCode}. ${errorMsg.substring(0, 200)}`);
          }
          throw new Error('No JSON found in scraper output');
        }
      }
      
      // Check if the JSON contains an error
      if (jsonData && jsonData.error) {
        console.error('Script returned error:', jsonData.error);
        return res.status(500).json({
          success: false,
          error: jsonData.error,
          details: jsonData.stack || stderr || stdout.substring(0, 500)
        });
      }
    } catch (parseError) {
      console.error('Error parsing scraper output:', parseError);
      console.error('Raw stdout (first 1000 chars):', stdout.substring(0, 1000));
      console.error('Raw stderr:', stderr);
      console.error('Exit code:', exitCode);
      return res.status(500).json({
        success: false,
        error: 'Failed to parse scraper output',
        details: stderr || stdout.substring(0, 1000),
        exitCode: exitCode
      });
    }

    if (!jsonData) {
      console.error('No jsonData after parsing');
      return res.status(500).json({
        success: false,
        error: 'No data returned from scraper',
        details: stdout.substring(0, 1000)
      });
    }

    // Debug: Log what we got
    console.log('Parsed JSON keys:', Object.keys(jsonData));
    console.log('Has sug_list?', !!jsonData.sug_list);
    console.log('sug_list type:', typeof jsonData.sug_list);
    console.log('sug_list is array?', Array.isArray(jsonData.sug_list));
    
    // Debug: Check the actual sug_list content
    if (jsonData.sug_list) {
      console.log('sug_list length:', Array.isArray(jsonData.sug_list) ? jsonData.sug_list.length : 'N/A (not array)');
      console.log('sug_list value (first 500 chars):', JSON.stringify(jsonData.sug_list).substring(0, 500));
      
      // Check if it's an object with array-like properties
      if (!Array.isArray(jsonData.sug_list) && typeof jsonData.sug_list === 'object') {
        console.log('sug_list object keys:', Object.keys(jsonData.sug_list));
        console.log('sug_list object values sample:', Object.values(jsonData.sug_list).slice(0, 3));
      }
    }
    
    // Extract sug_list from the response
    // Handle both direct array and nested in sug_list property
    let suggestions = [];
    
    if (Array.isArray(jsonData.sug_list)) {
      suggestions = jsonData.sug_list;
      console.log('Using sug_list as direct array, length:', suggestions.length);
    } else if (jsonData.sug_list && typeof jsonData.sug_list === 'object') {
      // If sug_list is an object, try to find an array inside it
      console.log('sug_list is an object, searching for arrays...');
      const possibleArrays = Object.values(jsonData.sug_list).filter(Array.isArray);
      console.log('Found', possibleArrays.length, 'arrays in sug_list object');
      if (possibleArrays.length > 0) {
        suggestions = possibleArrays[0];
        console.log('Using first array found, length:', suggestions.length);
      } else {
        // Maybe sug_list itself should be treated as an array-like object?
        // Check if it has numeric keys or length property
        if (jsonData.sug_list.length !== undefined) {
          console.log('sug_list has length property:', jsonData.sug_list.length);
          // Try to convert object to array if it has numeric keys
          const keys = Object.keys(jsonData.sug_list).filter(k => !isNaN(parseInt(k)));
          if (keys.length > 0) {
            suggestions = keys.map(k => jsonData.sug_list[k]);
            console.log('Converted sug_list object to array, length:', suggestions.length);
          }
        }
      }
    } else if (Array.isArray(jsonData)) {
      // If the root is an array, use it directly
      suggestions = jsonData;
      console.log('Using root as array, length:', suggestions.length);
    } else if (jsonData.data && Array.isArray(jsonData.data)) {
      // Fallback to data array if sug_list doesn't exist
      suggestions = jsonData.data;
      console.log('Using data array, length:', suggestions.length);
    }
    
    // Debug: Log suggestions count
    console.log('Final suggestions count:', suggestions.length);
    if (suggestions.length > 0) {
      console.log('First suggestion sample:', JSON.stringify(suggestions[0], null, 2));
    } else {
      console.log('⚠️ No suggestions found! Full jsonData structure:', JSON.stringify(jsonData, null, 2).substring(0, 2000));
    }
    
    // Format the suggestions for the frontend
    const formattedResults = suggestions
      .map((item, index) => {
        // Handle different data structures
        const phrase = item.content || item.text || item.title || item.name || String(item);
        const type = item.sug_type || item.type || '';
        const extraInfo = item.extra_info || item.extraInfo || item.metadata || {};
        
        return {
          id: index + 1,
          phrase: phrase,
          type: type,
          extraInfo: extraInfo
        };
      })
      // Filter out trends with less than 3 words
      .filter(item => {
        const wordCount = item.phrase.trim().split(/\s+/).length;
        return wordCount >= 3;
      })
      // Re-index after filtering
      .map((item, index) => ({
        ...item,
        id: index + 1
      }));

    res.json({
      success: true,
      keyword: keyword.trim(),
      count: formattedResults.length,
      requestedCount: resultCount,
      results: formattedResults,
      rawData: jsonData // Include raw data for debugging
    });

  } catch (error) {
    console.error('Error executing TikTok scraper:', error);
    
    // Handle timeout
    if (error.code === 'ETIMEDOUT' || error.signal === 'SIGTERM') {
      return res.status(504).json({
        success: false,
        error: 'Request timeout - scraper took too long to execute'
      });
    }

    res.status(500).json({
      success: false,
      error: 'Failed to execute scraper',
      message: error.message
    });
  }
});

/**
 * POST /api/trend-discovery/videos
 * Search for top videos by phrase/trend using Apify
 */
router.post('/videos', async (req, res) => {
  try {
    const { phrase, limit = 5 } = req.body;

    if (!phrase || typeof phrase !== 'string' || phrase.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Phrase is required and must be a non-empty string'
      });
    }

    // Validate limit
    const videoLimit = parseInt(limit, 10);
    if (isNaN(videoLimit) || videoLimit < 1 || videoLimit > 20) {
      return res.status(400).json({
        success: false,
        error: 'Limit must be a number between 1 and 20'
      });
    }

    if (!process.env.APIFY_API_TOKEN && !process.env.APIFY_TOKEN) {
      return res.status(500).json({
        success: false,
        error: 'Apify API token not configured'
      });
    }

    console.log(`🎬 Searching TikTok videos for phrase: "${phrase}" (limit: ${videoLimit})`);

    // Use searchQueries for phrase search
    const trimmedPhrase = phrase.trim();

    // Prepare Apify input for TikTok search
    // Using the TikTok scraper actor: OtzYfK1ndEGdwWFKQ
    const input = {
      searchQueries: [trimmedPhrase], // Use searchQueries for phrase search
      searchSection: '', // Must be empty string, "/video", or "/user"
      resultsPerPage: 5, // Scrape only top 5 videos
      profileScrapeSections: ['videos'],
      profileSorting: 'latest', // Use 'latest' for most recent videos
      excludePinnedPosts: false,
      maxProfilesPerQuery: 10,
      shouldDownloadVideos: true, // Download videos so we can show them in popup
      shouldDownloadCovers: true, // Download covers for thumbnails
      shouldDownloadSubtitles: false,
      shouldDownloadSlideshowImages: false
    };

    console.log('Apify input:', JSON.stringify(input, null, 2));

    // Run the Apify actor
    const run = await apifyClient.actor('OtzYfK1ndEGdwWFKQ').call(input);
    console.log(`✅ Apify run completed: ${run.id}`);

    // Fetch results from dataset
    const { items } = await apifyClient.dataset(run.defaultDatasetId).listItems();

    if (!items || items.length === 0) {
      return res.json({
        success: true,
        phrase: trimmedPhrase,
        count: 0,
        videos: []
      });
    }

    // Debug: Log first item structure to see what fields Apify returns
    if (items.length > 0) {
      console.log('Sample Apify item keys:', Object.keys(items[0]));
      console.log('Sample cover fields:', {
        apifyCoverUrl: items[0].apifyCoverUrl,
        coverUrls: items[0].coverUrls,
        cover: items[0].cover,
        coverUrl: items[0].coverUrl,
        coverMedium: items[0].coverMedium,
        dynamicCover: items[0].dynamicCover,
        originCover: items[0].originCover
      });
    }

    // Process and format videos with engagement data
    const videos = items
      .slice(0, videoLimit) // Limit to requested number
      .map((item, index) => {
        // Extract engagement metrics (handle different field names)
        const views = item.playCount || 
                     item.videoPlayCount || 
                     item.videoViewCount || 
                     item.viewCount || 
                     item.views || 
                     item.view_count || 
                     item.views_count || 
                     item.video_view_count || 
                     0;

        const likes = item.diggCount || 
                     item.likeCount || 
                     item.likesCount || 
                     item.likes || 
                     item.like_count || 
                     item.likes_count || 
                     0;

        const comments = item.commentCount || 
                        item.commentsCount || 
                        item.comments || 
                        item.comment_count || 
                        item.comments_count || 
                        0;

        const shares = item.shareCount || 
                      item.shares || 
                      item.share_count || 
                      item.shares_count || 
                      0;

        // Get video URL - prioritize Apify's downloaded video URL
        // Apify downloads videos when shouldDownloadVideos: true
        // Use same logic as video library (TrendSpotter.js line 3306)
        const videoUrl = item.apifyMediaUrl ||  // Apify's permanent media URL (downloaded)
                        item.mediaUrls?.[0] ||  // Apify's media URLs array (first element)
                        (typeof item.mediaUrls === 'string' ? item.mediaUrls : null) ||  // If mediaUrls is a string
                        item.videoUrl || 
                        item.video_url || 
                        item.webVideoUrl ||
                        item.videoDownloadUrl ||  // Apify download URL
                        item.downloadUrl ||  // Alternative download URL
                        item.url || 
                        null;

        // Get cover/thumbnail - prioritize downloaded cover
        // Apify downloads covers when shouldDownloadCovers: true
        const coverUrl = item.apifyCoverUrl ||  // Apify's downloaded cover URL
                        item.coverUrls?.[0] ||  // Apify's cover URLs array
                        item.cover || 
                        item.coverUrl || 
                        item.cover_url || 
                        item.coverMedium ||  // Alternative cover field
                        item.coverThumb ||   // Alternative cover field
                        item.thumbnail ||
                        item.dynamicCover || // TikTok dynamic cover
                        item.originCover ||  // TikTok origin cover
                        null;

        // Get author info
        const author = item.authorMeta?.name || 
                      item.authorMeta?.uniqueId || 
                      item.author?.username || 
                      item.username || 
                      'Unknown';

        // Get caption/text
        const caption = item.text || 
                       item.caption || 
                       item.description || 
                       '';

        // Get post date/timestamp
        // TikTok timestamps are usually in seconds (Unix timestamp)
        const timestamp = item.createTime || 
                         item.timestamp || 
                         item.createdAt || 
                         item.created_at || 
                         item.date || 
                         item.postDate || 
                         item.uploadDate ||
                         item.timeCreated ||
                         null;

        // Convert timestamp to Date object if it exists
        let postDate = null;
        if (timestamp) {
          // If timestamp is in seconds (TikTok format), convert to milliseconds
          const timestampMs = timestamp.toString().length === 10 ? timestamp * 1000 : timestamp;
          postDate = new Date(timestampMs);
        }

        return {
          id: index + 1,
          videoUrl: videoUrl,
          coverUrl: coverUrl,
          author: author,
          caption: caption,
          postDate: postDate ? postDate.toISOString() : null, // Store as ISO string for easy parsing
          engagement: {
            views: parseInt(views) || 0,
            likes: parseInt(likes) || 0,
            comments: parseInt(comments) || 0,
            shares: parseInt(shares) || 0
          },
          // Include raw data for debugging
          rawData: item
        };
      })
      .filter(video => video.videoUrl !== null); // Only include videos with valid URLs

    res.json({
      success: true,
      phrase: trimmedPhrase,
      count: videos.length,
      requestedLimit: videoLimit,
      videos: videos
    });

  } catch (error) {
    console.error('Error searching TikTok videos:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to search videos',
      message: error.message
    });
  }
});

module.exports = router;
