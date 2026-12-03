const express = require('express');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const router = express.Router();

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/**
 * Analyze hook patterns using Gemini 2.5 Flash
 * 
 * OPTIMIZATION: Frontend limits to top 300 ads ranked by selected metric (ROAS/CTR/Spend/Revenue)
 * to ensure reasonable response times for large datasets. Results are cached per day to avoid
 * redundant LLM calls.
 */
router.post('/analyze', async (req, res) => {
  try {
    const { ads, minSpend, days } = req.body;
    
    if (!ads || ads.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No ads provided for analysis'
      });
    }

    console.log(`📊 Hook Analysis Request: ${ads.length} ads received (frontend pre-filtered to top performers by selected metric)`);

    // Filter ads by spend threshold first
    let filteredAds = ads.filter(ad => parseFloat(ad.total_spend || 0) >= minSpend);
    
    if (filteredAds.length === 0) {
      return res.status(400).json({
        success: false,
        error: `No ads found with spend >= $${minSpend}`
      });
    }
    
    console.log(`🎯 Processing ${filteredAds.length} ads after spend threshold filter (>= $${minSpend})`);
    
    // Debug: Check video URLs in filtered ads
    console.log('🎬 Video URLs in filtered ads:');
    filteredAds.forEach((ad, index) => {
      console.log(`  ${index + 1}. ${ad.ad_name?.substring(0, 30)}... -> ${ad.video_url?.substring(0, 50)}...`);
    });

    // Deduplicate ads by video URL - only pass unique videos to LLM
    const uniqueVideoAds = [];
    const seenVideoUrls = new Set();
    
    for (const ad of filteredAds) {
      if (ad.video_url && !seenVideoUrls.has(ad.video_url)) {
        seenVideoUrls.add(ad.video_url);
        uniqueVideoAds.push(ad);
      }
    }
    
    console.log(`🎬 Deduplication: ${filteredAds.length} total ads -> ${uniqueVideoAds.length} unique videos`);

    // Create video URL mapping table (URL => Letter) - only on unique videos
    const videoUrlMap = {};
    const videoUrlReverseMap = {};
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    
    uniqueVideoAds.forEach((ad, index) => {
      console.log(`🎬 Processing unique video ${index + 1}:`, {
        adName: ad.ad_name?.substring(0, 50) + '...',
        hasVideoUrl: !!ad.video_url,
        videoUrl: ad.video_url?.substring(0, 50) + '...'
      });
      
      if (ad.video_url) {
        const letter = letters[index % letters.length];
        videoUrlMap[ad.video_url] = letter;
        videoUrlReverseMap[letter] = ad.video_url;
        console.log(`✅ Mapped unique video ${letter}:`, ad.video_url?.substring(0, 50) + '...');
      } else {
        console.log(`❌ No video URL for unique ad:`, ad.ad_name?.substring(0, 50) + '...');
      }
    });
    
    console.log('📋 Video URL Mapping:', Object.keys(videoUrlMap).length, 'unique videos');
    console.log('🔤 Sample mappings:', Object.entries(videoUrlMap).slice(0, 3));
    console.log('🔄 Reverse mapping:', Object.keys(videoUrlReverseMap).length, 'entries');
    console.log('🔄 Reverse sample:', Object.entries(videoUrlReverseMap).slice(0, 3));
    
    // Prepare data for Gemini analysis (only unique videos)
    const analysisData = uniqueVideoAds.map(ad => ({
      raw_ad_id: ad.raw_ad_id || ad.ad_id, // Add ad ID for time series chart
      ad_name: ad.ad_name,
      video_id: videoUrlMap[ad.video_url] || 'UNKNOWN',
      video_url: ad.video_url || '', // Keep original for frontend
      thumbstop: parseFloat(ad.thumbstop || 0).toFixed(2),
      hold_rate: parseFloat(ad.hold_rate || 0).toFixed(2),
      total_spend: parseFloat(ad.total_spend || 0).toFixed(2),
      total_revenue: parseFloat(ad.total_revenue || 0).toFixed(2),
      roas: parseFloat(ad.roas || 0).toFixed(2),
      ctr: parseFloat(ad.ctr || 0).toFixed(2),
      total_clicks: parseFloat(ad.total_clicks || 0),
      total_impressions: parseFloat(ad.total_impressions || 0),
      total_purchases: parseFloat(ad.total_purchases || 0),
      // Visual features
      visual_description: ad.cf_visual_description || '',
      cf_visual_description: ad.cf_visual_description || '',
      setting: ad.cf_setting || 'Unknown',
      lighting: ad.cf_lighting || 'Unknown',
      camera_work: ad.cf_camera_work || 'Unknown',
      dominant_color: ad.cf_dominant_color || 'Unknown',
      person_position: ad.cf_person_position || 'Unknown',
      product_position: ad.cf_product_position || 'Unknown',
      // Text features
      text_overlay_content: ad.cf_text_overlay_content || '',
      cf_text_overlay_content: ad.cf_text_overlay_content || '',
      text_position: ad.cf_text_position || 'Unknown',
      text_color: ad.cf_text_color || 'Unknown',
      text_size: ad.cf_text_size || 'Unknown',
      // Audio features
      audio_text_content: ad.cf_audio_text_content || '',
      cf_audio_text_content: ad.cf_audio_text_content || '',
      voiceover: ad.cf_voiceover || 0,
      music_playing: ad.cf_music_playing || 0,
      voice_gender: ad.cf_voice_gender || 'Unknown',
      voice_age: ad.cf_voice_age || 'Unknown',
      voice_tone: ad.cf_voice_tone || 'Unknown',
      music_genre: ad.cf_music_genre || 'Unknown',
      music_mood: ad.cf_music_mood || 'Unknown'
    }));

    // Create the prompt for Gemini
    const prompt = `Analyze video ad hooks based on the attached data. This analysis includes all unique video ads that meet the spend threshold ($${minSpend}), providing a comprehensive view of hook patterns across the entire dataset.

    IMPORTANT: You have access to ${uniqueVideoAds.length} unique video ads (deduplicated by video URL) with their creative content and performance metrics. Analyze the VISUAL, AUDIO, and TEXT OVERLAY characteristics TOGETHER to identify unified hook patterns.

    CRITICAL JSON FORMATTING RULES - FOLLOW STRICTLY:
    - Your response must start with { and end with }
    - Return ONLY the JSON object - no markdown code blocks (no \`\`\`json or \`\`\`)
    - No explanatory text before or after the JSON
    - Use proper JSON syntax: double quotes for strings, no trailing commas
    - Ensure all brackets and braces are properly closed
    - Numbers should be numeric values, not strings (e.g., 3.45 not "3.45")
    - If you include any text outside the JSON structure, the analysis will FAIL

    Return a JSON object with this EXACT structure:

    {
      "patterns": [
        {
          "patternNumber": 1,
          "name": "Pattern Name",
          "description": "Analysis of why this unified pattern works based on the data",
          "visualElements": "Camera angles, lighting, setting, visual focus from visual_description field",
          "audioCharacteristics": "Voiceover style, tone, delivery, music from audio_text_content field", 
          "textOverlay": "Messaging, positioning, style from text_overlay_content field",
          "hookStrategy": "How visual, audio, and text work together to create the hook",
          "examples": [
            {
              "adName": "Exact ad name from data",
              "videoId": "A",
              "description": "Specific visual/audio/text details from data fields",
              "hookRate": 3.45,
              "holdRate": 1.39,
              "spend": 4286.15,
              "roas": 0.58
            },
            {
              "adName": "Another exact ad name from data",
              "videoId": "B",
              "description": "Another specific visual/audio/text details from data fields", 
              "hookRate": 3.99,
              "holdRate": 1.17,
              "spend": 2235.97,
              "roas": 0.65
            }
          ]
        }
      ]
    }

    REQUIREMENTS - FOLLOW MECE PRINCIPLE (Mutually Exclusive, Collectively Exhaustive):
    
    MUTUALLY EXCLUSIVE (No Overlaps):
    1. Each video ID must appear in EXACTLY ONE pattern - NO DUPLICATES across patterns
    2. Patterns must be clearly DISTINCT with no overlap in defining characteristics
    3. If a video could fit multiple patterns, assign it to the BEST fitting pattern based on its primary/dominant hook strategy
    4. Avoid creating similar or overlapping patterns - merge similar patterns into one broader pattern if needed
    
    COLLECTIVELY EXHAUSTIVE (Cover Everything):
    5. ALL ${uniqueVideoAds.length} videos must be assigned to a pattern - account for every video ID (A through ${String.fromCharCode(64 + uniqueVideoAds.length)})
    6. If some videos don't fit existing patterns well, create NEW distinct patterns for them rather than forcing them into existing ones
    7. Every video in the dataset must appear somewhere in your analysis
    
    CLUSTERING GUIDANCE:
    8. Group ads DYNAMICALLY based on similar COMBINED characteristics (visual + audio + text overlay working together)
    9. Let each pattern represent a complete creative approach - group size should be based on natural similarity
    10. You can have patterns with 1-50+ examples depending on how many ads share similar characteristics
    11. Don't force specific group sizes - let the data dictate clustering
    12. Aim for 3-8 distinct patterns total (but can be more/less depending on data diversity)
    
    DATA ACCURACY:
    13. CRITICAL: Use EXACT creative content from the data fields for descriptions - do NOT generalize or paraphrase
    14. The "description" field should use specific details from visual_description, audio_text_content, and text_overlay_content fields
    15. Match each video_id to the correct ad_name and performance metrics from the data
    16. Include ALL performance metrics: hookRate, holdRate, spend, roas (use exact numeric values from data)
    17. Return ONLY the JSON object with no additional text - your entire response should be parseable as JSON

        Data to analyze (filtered for ads with spend >= $${minSpend}):
        ${JSON.stringify(analysisData, null, 2)}`;

    // Call Gemini 2.5 Flash
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
    const result = await model.generateContent(prompt);
    const response = await result.response;
    const analysisText = response.text();
    
    // Debug: Log the raw response
    console.log('Raw Gemini response:', analysisText.substring(0, 500));
    
    // Parse JSON response - handle markdown-wrapped JSON
    let analysis;
    try {
      // First, try to extract JSON from markdown code blocks
      let jsonText = analysisText;
      
      // Check if response is wrapped in markdown code blocks
      if (jsonText.includes('```json')) {
        const jsonMatch = jsonText.match(/```json\s*([\s\S]*?)\s*```/);
        if (jsonMatch) {
          jsonText = jsonMatch[1].trim();
          console.log('📝 Extracted JSON from markdown wrapper');
        }
      }
      
      analysis = JSON.parse(jsonText);
      console.log('✅ Successfully parsed JSON response');
      console.log('📊 Found patterns:', analysis.patterns?.length || 0);
    } catch (error) {
      console.error('❌ Failed to parse JSON response:', error);
      console.log('Raw response:', analysisText);
      // Fallback to treating as text
      analysis = { patterns: [], rawText: analysisText };
    }

    // Debug: Verify video ID mapping
    console.log('🔍 Video ID Mapping Verification:');
    analysis.patterns?.forEach((pattern, pIdx) => {
      console.log(`Pattern ${pIdx + 1}: ${pattern.name}`);
      pattern.examples?.forEach((example, eIdx) => {
        const expectedUrl = videoUrlReverseMap[example.videoId];
        const expectedAd = analysisData.find(ad => ad.video_url === expectedUrl);
        console.log(`  Example ${eIdx + 1}: videoId=${example.videoId}, expectedUrl=${expectedUrl?.substring(0, 50)}..., expectedAd=${expectedAd?.ad_name?.substring(0, 50)}..., description=${example.description?.substring(0, 50)}...`);
      });
    });
    
    // Debug: Log what we're sending to frontend
    console.log('📤 Sending response to frontend:', {
      analysisType: typeof analysis,
      patternsCount: analysis.patterns?.length || 0,
      videoDataLength: analysisData.length,
      videoUrlMapKeys: Object.keys(videoUrlReverseMap),
      videoUrlMapSample: Object.entries(videoUrlReverseMap).slice(0, 3)
    });

    res.json({
      success: true,
      analysis: analysis, // Now sending parsed JSON object instead of text
      videoData: analysisData, // Include video data for frontend parsing
      videoUrlMap: videoUrlReverseMap, // Include reverse mapping for frontend
      metadata: {
        totalAds: filteredAds.length,
        uniqueVideos: uniqueVideoAds.length,
        minSpend: minSpend,
        days: days,
        analyzedAt: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Hook analysis error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to analyze hook patterns'
    });
  }
});

module.exports = router;
