#!/usr/bin/env node
/**
 * Generate Derived Patterns from Asset Analysis AI Labels
 * 
 * This script uses LLM (Gemini) to analyze the 4 Asset Analysis AI labels:
 * - visual_description
 * - text_overlay_description
 * - audio_description
 * - most_distinct_thing
 * 
 * And derives 3 new pattern labels:
 * - hook_pattern: How the ad hooks attention (from visual + audio + text)
 * - messaging_pattern: Core messaging strategy (from text + audio)
 * - concept_pattern: Overall creative concept (from visual + outlier)
 */

const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const ACCOUNT_ID = process.env.ACCOUNT_ID || 'act_1000000000000001';
const CLUSTER_BATCH_SIZE = 20; // Cluster 20 ads together in one request
const DELAY_BETWEEN_CLUSTERS = 2000; // 2 seconds between cluster requests (higher rate limit allows this)

/**
 * LLM Prompt for deriving patterns
 */
const PATTERN_ANALYSIS_PROMPT = `You are an expert ad analyst. Analyze the following ad creative data and derive 3 pattern labels.

AD CREATIVE DATA:
Visual Description: {visual_description}
Text Overlay Description: {text_overlay_description}
Audio Description: {audio_description}
Most Distinct Thing: {most_distinct_thing}

TASK: Based on the 4 AI labels above, derive 3 pattern categories:

1. HOOK PATTERN: How does this ad hook attention in the first 3 seconds?
   - Analyze: Visual opening, audio hook, text overlay opening
   - Examples: "Question Hook", "Transformation Reveal", "Product Close-up", "UGC Testimonial", "Comparison Hook", "Urgency Hook"
   - Return: A concise label (2-4 words) describing the hook strategy

2. MESSAGING PATTERN: What is the core messaging strategy?
   - Analyze: Text overlay content, audio narration/voiceover, overall message
   - Examples: "Value Proposition", "Social Proof", "Price-Driven", "Emotional Appeal", "Feature-Focused", "Problem-Solution"
   - Return: A concise label (2-4 words) describing the messaging approach

3. CONCEPT PATTERN: What is the overall creative concept?
   - Analyze: Visual style, most distinct element, overall creative approach
   - Examples: "Before & After Transformation", "Product Demo", "Daily Routine", "UGC Content", "Educational How-To", "Lifestyle Showcase"
   - Return: A concise label (2-4 words) describing the creative concept

CRITICAL REQUIREMENTS:
- Each pattern must be a SHORT, ACTIONABLE label (2-4 words max)
- Use consistent naming: Title Case, no punctuation
- Be specific but not overly detailed
- Focus on what makes this ad unique/effective
- If information is missing, use "Unknown" for that pattern

Return your response as a JSON object with this EXACT structure:
{
  "hook_pattern": "Pattern Name",
  "messaging_pattern": "Pattern Name",
  "concept_pattern": "Pattern Name"
}

Return ONLY the JSON object - no markdown, no explanation, no additional text.`;

/**
 * Get assets that need pattern analysis
 */
async function getAssetsNeedingAnalysis() {
  const query = `
    SELECT 
      id,
      account_id,
      raw_ad_id,
      ad_name,
      asset_id,
      visual_description,
      text_overlay_description,
      audio_description,
      most_distinct_thing,
      hook_pattern,
      messaging_pattern,
      concept_pattern
    FROM t_asset_analysis
    WHERE account_id = $1
      AND visual_description IS NOT NULL
      AND visual_description != ''
      AND (hook_pattern IS NULL OR messaging_pattern IS NULL OR concept_pattern IS NULL)
    ORDER BY created_at DESC
    LIMIT 1000
  `;

  const result = await pool.query(query, [ACCOUNT_ID]);
  return result.rows;
}

/**
 * Analyze a single asset with LLM (with retry logic for rate limits)
 */
async function analyzeAssetPatterns(asset, retryCount = 0) {
  const maxRetries = 3;
  
  try {
    // Use gemini-2.5-flash-lite for text-to-text analysis (lighter, faster model)
    // Since we're analyzing text labels (not images/videos), we don't need the image model
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });

    // Build prompt with actual data
    const prompt = PATTERN_ANALYSIS_PROMPT
      .replace('{visual_description}', asset.visual_description || 'Not available')
      .replace('{text_overlay_description}', asset.text_overlay_description || 'Not available')
      .replace('{audio_description}', asset.audio_description || 'Not available')
      .replace('{most_distinct_thing}', asset.most_distinct_thing || 'Not available');

    console.log(`  🤖 Analyzing patterns for: ${asset.ad_name?.substring(0, 50)}...`);

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    // Parse JSON response
    let patterns;
    try {
      // Remove markdown code blocks if present
      const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      patterns = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error(`  ⚠️  Failed to parse JSON response:`, text.substring(0, 200));
      // Try to extract JSON from response
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        patterns = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No valid JSON found in response');
      }
    }

    // Validate patterns
    if (!patterns.hook_pattern || !patterns.messaging_pattern || !patterns.concept_pattern) {
      throw new Error('Missing required pattern fields');
    }

    return {
      hook_pattern: patterns.hook_pattern.trim(),
      messaging_pattern: patterns.messaging_pattern.trim(),
      concept_pattern: patterns.concept_pattern.trim()
    };

  } catch (error) {
    // Check if it's a rate limit error
    const isRateLimitError = error.message.includes('429') || 
                             error.message.includes('Too Many Requests') ||
                             error.message.includes('quota') ||
                             error.message.includes('rate limit');
    
    if (isRateLimitError && retryCount < maxRetries) {
      // Calculate exponential backoff: 10s, 20s, 40s
      const waitTime = Math.min(10000 * Math.pow(2, retryCount), 60000);
      console.warn(`  ⚠️  Rate limit hit. Waiting ${waitTime / 1000}s before retry (${retryCount + 1}/${maxRetries})...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
      return analyzeAssetPatterns(asset, retryCount + 1);
    }
    
    console.error(`  ❌ Error analyzing asset ${asset.asset_id}:`, error.message);
    // Return default patterns on error
    return {
      hook_pattern: 'Unknown',
      messaging_pattern: 'Unknown',
      concept_pattern: 'Unknown'
    };
  }
}

/**
 * Update asset with derived patterns
 */
async function updateAssetPatterns(assetId, accountId, patterns) {
  const query = `
    UPDATE t_asset_analysis
    SET 
      hook_pattern = $1,
      messaging_pattern = $2,
      concept_pattern = $3,
      updated_at = NOW()
    WHERE asset_id = $4 AND account_id = $5
    RETURNING id
  `;

  await pool.query(query, [
    patterns.hook_pattern,
    patterns.messaging_pattern,
    patterns.concept_pattern,
    assetId,
    accountId
  ]);
}

/**
 * Main function to process assets
 */
async function generateDerivedPatterns() {
  try {
    console.log(`🚀 Starting derived pattern generation for account: ${ACCOUNT_ID}`);
    
    const assets = await getAssetsNeedingAnalysis();
    console.log(`📊 Found ${assets.length} assets needing pattern analysis`);

    if (assets.length === 0) {
      console.log('✅ All assets already have derived patterns!');
      return;
    }

    let processedCount = 0;
    let errorCount = 0;

    // Process in batches
    for (let i = 0; i < assets.length; i += BATCH_SIZE) {
      const batch = assets.slice(i, i + BATCH_SIZE);
      console.log(`\n📦 Processing batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(assets.length / BATCH_SIZE)} (${batch.length} assets)`);

      for (const asset of batch) {
        try {
          const patterns = await analyzeAssetPatterns(asset);
          await updateAssetPatterns(asset.asset_id, asset.account_id, patterns);
          processedCount++;
          console.log(`  ✅ Processed: ${asset.ad_name?.substring(0, 50)}...`);
          console.log(`     Hook: ${patterns.hook_pattern}, Messaging: ${patterns.messaging_pattern}, Concept: ${patterns.concept_pattern}`);

          // Delay between individual assets to respect rate limits
          // gemini-1.5-flash has higher quota, but we use 7s to be safe
          // This ensures we stay well under any rate limits
          if (i + 1 < assets.length) {
            console.log(`  ⏳ Waiting ${DELAY_BETWEEN_ASSETS / 1000}s before next asset...`);
            await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_ASSETS));
          }
        } catch (error) {
          errorCount++;
          console.error(`  ❌ Error processing asset ${asset.asset_id}:`, error.message);
        }
      }

      // Additional delay between batches (already have delay between assets, but extra safety)
      if (i + BATCH_SIZE < assets.length) {
        console.log(`  ⏳ Batch complete. Waiting ${DELAY_BETWEEN_BATCHES / 1000}s before next batch...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_BATCHES));
      }
    }

    console.log(`\n✨ Pattern generation complete!`);
    console.log(`  ✅ Successfully processed: ${processedCount} assets`);
    console.log(`  ❌ Errors: ${errorCount} assets`);

  } catch (error) {
    console.error('❌ Fatal error:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

// Run the script
if (require.main === module) {
  generateDerivedPatterns()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateDerivedPatterns };

