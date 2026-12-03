#!/usr/bin/env node
/**
 * Batch Copy Theme Clustering Script
 * 
 * This script runs the default 7-day copy theme clustering analysis 
 * for all active ad accounts with recent performance data and creative content.
 * 
 * Usage:
 *   node scripts/batch-copy-theme-clustering.js [options]
 *   
 * Options:
 *   --dry-run      : Show accounts that would be processed without running analysis
 *   --account-id   : Process only specific account (e.g., --account-id act_123456)
 *   --max-accounts : Limit number of accounts to process (e.g., --max-accounts 5)
 *   --skip-cache   : Skip accounts that already have cached results
 *   --parallel     : Number of accounts to process in parallel (default: 1, max: 5)
 */

const { Pool } = require('pg');
const path = require('path');
require('dotenv').config();

// Import the chat service directly
const ChatService = require('../server/services/chatService');

// Configuration
const DEFAULT_DATE_RANGE_DAYS = 7;
const MIN_SPEND_THRESHOLD = 50; // Minimum spend in last 7 days to be considered active
const MIN_ADS_WITH_CONTENT = 5; // Minimum ads with creative content for clustering

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Parse command line arguments
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const skipCache = args.includes('--skip-cache');
const specificAccountId = args.find(arg => arg.startsWith('--account-id='))?.split('=')[1];
const maxAccountsArg = args.find(arg => arg.startsWith('--max-accounts='))?.split('=')[1];
const maxAccounts = maxAccountsArg ? parseInt(maxAccountsArg) : null;
const parallelArg = args.find(arg => arg.startsWith('--parallel='))?.split('=')[1];
const parallelCount = parallelArg ? Math.min(parseInt(parallelArg), 5) : 1; // Max 5 parallel to avoid overwhelming system

class CopyThemeClusteringBatch {
  constructor() {
    this.processedAccounts = 0;
    this.successfulAccounts = 0;
    this.failedAccounts = 0;
    this.skippedAccounts = 0;
    this.startTime = Date.now();
  }

  async getActiveAccounts() {
    console.log('🔍 Finding active ad accounts with copy content...');
    
    let accountFilter = '';
    if (specificAccountId) {
      accountFilter = `AND adp.raw_account_id = '${specificAccountId}'`;
      console.log(`   📌 Filtering to specific account: ${specificAccountId}`);
    }

    const query = `
      WITH recent_performance AS (
        SELECT 
          adp.raw_account_id,
          COUNT(DISTINCT a.raw_ad_id) as total_ads,
          SUM(adp.spend) as total_spend,
          SUM(adp.impressions) as total_impressions,
          SUM(adp.clicks) as total_clicks,
          SUM(adp.purchases) as total_conversions
        FROM t_ad_daily_performance adp
        JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
        WHERE adp.date >= (CURRENT_DATE AT TIME ZONE 'America/New_York')::date - INTERVAL '${DEFAULT_DATE_RANGE_DAYS} days'
          ${accountFilter}
        GROUP BY adp.raw_account_id
        HAVING SUM(adp.spend) >= ${MIN_SPEND_THRESHOLD}
      ),
      creative_content AS (
        SELECT 
          adp.raw_account_id,
          COUNT(DISTINCT CASE 
            WHEN (il.f_headline IS NOT NULL AND LENGTH(TRIM(il.f_headline)) > 10) 
              OR (il.f_primary_text IS NOT NULL AND LENGTH(TRIM(il.f_primary_text)) > 10)
              OR (il.f_description IS NOT NULL AND LENGTH(TRIM(il.f_description)) > 10)
              OR (vl.cf_audio_text_content IS NOT NULL AND LENGTH(TRIM(vl.cf_audio_text_content)) > 10)
              OR (vl.cf_text_overlay_content IS NOT NULL AND LENGTH(TRIM(vl.cf_text_overlay_content)) > 10)
              OR (vl.cf_visual_description IS NOT NULL AND LENGTH(TRIM(vl.cf_visual_description)) > 10)
            THEN a.raw_ad_id END
          ) as ads_with_content,
          COUNT(DISTINCT CASE WHEN il.id IS NOT NULL OR vl.id IS NOT NULL THEN a.raw_ad_id END) as ads_with_assets
        FROM t_ad_daily_performance adp
        JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
        LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = adp.raw_account_id
        LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = adp.raw_account_id
        WHERE adp.date >= (CURRENT_DATE AT TIME ZONE 'America/New_York')::date - INTERVAL '${DEFAULT_DATE_RANGE_DAYS} days'
          ${accountFilter}
        GROUP BY adp.raw_account_id
        HAVING COUNT(DISTINCT CASE 
          WHEN (il.f_headline IS NOT NULL AND LENGTH(TRIM(il.f_headline)) > 10) 
            OR (il.f_primary_text IS NOT NULL AND LENGTH(TRIM(il.f_primary_text)) > 10)
            OR (il.f_description IS NOT NULL AND LENGTH(TRIM(il.f_description)) > 10)
            OR (vl.cf_audio_text_content IS NOT NULL AND LENGTH(TRIM(vl.cf_audio_text_content)) > 10)
            OR (vl.cf_text_overlay_content IS NOT NULL AND LENGTH(TRIM(vl.cf_text_overlay_content)) > 10)
            OR (vl.cf_visual_description IS NOT NULL AND LENGTH(TRIM(vl.cf_visual_description)) > 10)
          THEN a.raw_ad_id END
        ) >= ${MIN_ADS_WITH_CONTENT}
      )
      SELECT 
        rp.raw_account_id,
        acc.name as account_name,
        rp.total_ads,
        rp.total_spend,
        rp.total_impressions,
        rp.total_clicks,
        rp.total_conversions,
        cc.ads_with_content,
        cc.ads_with_assets,
        ROUND((rp.total_clicks::float / NULLIF(rp.total_impressions, 0) * 100)::numeric, 2) as ctr,
        ROUND((rp.total_spend::float / NULLIF(rp.total_clicks, 0))::numeric, 2) as cpc,
        ROUND((rp.total_conversions::float / NULLIF(rp.total_clicks, 0) * 100)::numeric, 2) as cvr
      FROM recent_performance rp
      JOIN creative_content cc ON rp.raw_account_id = cc.raw_account_id
      LEFT JOIN t_ad_account acc ON acc.raw_account_id = rp.raw_account_id
      ORDER BY rp.total_spend DESC
      ${maxAccounts ? `LIMIT ${maxAccounts}` : ''}
    `;

    const result = await pool.query(query);
    return result.rows;
  }

  async checkExistingCache(accountId) {
    if (!skipCache) return null;
    
    try {
      // Check cache directly from database
      const query = `
        SELECT analysis_data, created_at, access_count
        FROM t_daily_analysis_cache 
        WHERE account_id = $1 
          AND analysis_type = 'copy_theme_analysis'
          AND analysis_date = CURRENT_DATE
          AND date_range_days = $2
          AND ad_name_filter IS NULL
        ORDER BY created_at DESC 
        LIMIT 1
      `;
      
      const result = await pool.query(query, [accountId, DEFAULT_DATE_RANGE_DAYS]);
      
      if (result.rows.length > 0) {
        return {
          cached: true,
          data: result.rows[0].analysis_data,
          metadata: {
            cached_at: result.rows[0].created_at,
            access_count: result.rows[0].access_count
          }
        };
      }
      
      return null;
    } catch (error) {
      // If cache check fails, proceed with analysis
      console.log(`   ⚠️  Cache check failed: ${error.message}`);
      return null;
    }
  }

  async runCopyThemeAnalysis(accountId, retryCount = 0) {
    const maxRetries = 2; // Max 2 retries for timeouts
    const retryPrefix = retryCount > 0 ? `(Retry ${retryCount}/${maxRetries}) ` : '';
    console.log(`   🤖 ${retryPrefix}Running copy theme clustering for ${accountId}...`);
    
    try {
      const startTime = Date.now();
      
      // Use the same approach as frontend - call the comprehensive creative analysis directly
      // First, get the copy content data using raw SQL queries (like frontend does)
      const dateRange = `adp.date >= ((CURRENT_DATE AT TIME ZONE 'America/New_York')::date - INTERVAL '${DEFAULT_DATE_RANGE_DAYS} days')`;
      
      console.log(`   📊 Fetching copy content data...`);
      const copyContentQuery = `
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          a.asset_id,
          -- Asset labeling IDs for prioritization
          il.id as image_labeling_id,
          vl.id as video_labeling_id,
          -- Asset URLs for preview
          COALESCE(il.url, vl.url) as asset_url,
          -- Media format detection
          CASE 
            WHEN il.id IS NOT NULL THEN 'Image'
            WHEN vl.id IS NOT NULL THEN 'Video'
            ELSE 'Unknown'
          END as media_format,
          -- Aggregate creative features to avoid GROUP BY issues
          STRING_AGG(DISTINCT COALESCE(il.f_headline, ''), ' | ') as headline,
          STRING_AGG(DISTINCT COALESCE(il.f_primary_text, ''), ' | ') as primary_text,
          STRING_AGG(DISTINCT COALESCE(il.f_description, ''), ' | ') as description,
          STRING_AGG(DISTINCT COALESCE(vl.cf_audio_text_content, ''), ' | ') as audio_text,
          STRING_AGG(DISTINCT COALESCE(vl.cf_text_overlay_content, ''), ' | ') as text_overlay,
          STRING_AGG(DISTINCT COALESCE(vl.cf_visual_description, ''), ' | ') as visual_description,
          STRING_AGG(DISTINCT COALESCE(vl.clip_audio_text, ''), ' | ') as clip_audio,
          SUM(adp.spend) as total_spend,
          SUM(adp.impressions) as total_impressions,
          SUM(adp.clicks) as total_clicks,
          SUM(adp.purchases) as total_conversions,
          SUM(adp.purchase_value) as total_revenue,
          ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 4) as ctr,
          ROUND((SUM(adp.purchases)::float / NULLIF(SUM(adp.clicks), 0) * 100)::numeric, 4) as cvr,
          ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas
        FROM t_ad a
        JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
        LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
        LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = $1
        WHERE adp.raw_account_id = $1
          AND ${dateRange}
        GROUP BY a.raw_ad_id, a.name, a.asset_id, il.id, vl.id, il.url, vl.url
        HAVING SUM(adp.impressions) >= 100
        ORDER BY roas DESC, total_spend DESC
      `;
      
      const copyContentResult = await pool.query(copyContentQuery, [accountId]);
      const copyContentData = copyContentResult.rows || [];
      
      console.log(`   📝 Found ${copyContentData.length} ads with copy content`);
      
      if (copyContentData.length === 0) {
        return {
          success: false,
          error: 'No ads found with sufficient copy content for clustering'
        };
      }
      
      // Filter and prioritize copy data (same logic as frontend)
      const validCopyData = copyContentData.filter(ad => {
        return parseFloat(ad.total_spend || 0) > 0;
      }).map(ad => {
        // Check if ad has real creative content
        const hasRealCreativeContent = (ad.headline && ad.headline.trim() && 
                                       ad.headline.trim() !== ad.ad_name && 
                                       ad.headline.trim().length > 10) ||
                                      (ad.primary_text && ad.primary_text.trim() && 
                                       ad.primary_text.trim() !== ad.ad_name && 
                                       ad.primary_text.trim().length > 10) ||
                                      (ad.description && ad.description.trim() && 
                                       ad.description.trim() !== ad.ad_name && 
                                       ad.description.trim().length > 10) ||
                                      (ad.audio_text && ad.audio_text.trim() && 
                                       ad.audio_text.trim() !== ad.ad_name && 
                                       ad.audio_text.trim().length > 10);
        
        return {
          ...ad,
          hasRealCreativeContent: hasRealCreativeContent
        };
      });
      
      // Prioritize ads with real creative content for clustering (EXACT same logic as frontend)
      const prioritizedCopyData = validCopyData.sort((a, b) => {
        // First priority: ads with assets (image/video labeling)
        const aHasAsset = !!(a.asset_id || a.image_labeling_id || a.video_labeling_id);
        const bHasAsset = !!(b.asset_id || b.image_labeling_id || b.video_labeling_id);
        
        if (aHasAsset && !bHasAsset) return -1;
        if (!aHasAsset && bHasAsset) return 1;
        
        // Second priority: ads with real creative content
        if (a.hasRealCreativeContent && !b.hasRealCreativeContent) return -1;
        if (!a.hasRealCreativeContent && b.hasRealCreativeContent) return 1;
        
        // Third priority: performance (ROAS)
        const aRoas = parseFloat(a.roas) || 0;
        const bRoas = parseFloat(b.roas) || 0;
        return bRoas - aRoas;
      });

      // Take all ads for clustering - no limit with new model capacity
      const topCopyData = prioritizedCopyData;
      
      const withCreativeContent = topCopyData.filter(ad => ad.hasRealCreativeContent).length;
      const withoutCreativeContent = topCopyData.filter(ad => !ad.hasRealCreativeContent).length;
      const withAssets = topCopyData.filter(ad => !!(ad.asset_id || ad.image_labeling_id || ad.video_labeling_id)).length;
      const withoutAssets = topCopyData.filter(ad => !(ad.asset_id || ad.image_labeling_id || ad.video_labeling_id)).length;
      
      console.log(`🎯 Copy Content Prioritization Results:`);
      console.log(`   - Total ads analyzed: ${validCopyData.length}`);
      console.log(`   - Ads with real creative content: ${withCreativeContent}`);
      console.log(`   - Ads without creative content: ${withoutCreativeContent}`);
      console.log(`   - Ads with assets: ${withAssets}`);
      console.log(`   - Ads without assets: ${withoutAssets}`);
      console.log(`   - Selected for clustering: ${topCopyData.length}`);
      
      console.log(`   🤖 Sending ${topCopyData.length} ads to LLM for clustering...`);
      
      // Prepare copy content data for LLM analysis (same structure as frontend)
      const copyAnalysisData = {
        totalAds: topCopyData.length,
        copySamples: topCopyData.map(ad => ({
          ad_name: ad.ad_name,
          headline: ad.headline || '',
          primary_text: ad.primary_text || '',
          description: ad.description || '',
          audio_text: ad.audio_text || '',
          text_overlay: ad.text_overlay || '',
          visual_description: ad.visual_description || '',
          clip_audio: ad.clip_audio || '',
          hasRealCreativeContent: ad.hasRealCreativeContent,
          asset_url: ad.asset_url || null,
          media_format: ad.media_format || null,
          hasAsset: !!(ad.asset_url && ad.asset_url.trim()),
          performance: {
            roas: ad.roas,
            ctr: ad.ctr,
            cvr: ad.cvr,
            spend: ad.total_spend,
            impressions: ad.total_impressions,
            conversions: ad.total_conversions
          }
        })),
        dateRange: `adp.date >= ((CURRENT_DATE AT TIME ZONE 'America/New_York')::date - INTERVAL '${DEFAULT_DATE_RANGE_DAYS} days')`
      };

      // Use EXACT SAME prompt as frontend
      const clusteringMessage = `**TASK: CLUSTER INDIVIDUAL ADS BY COPY CONTENT - EFFICIENT MAPPING APPROACH**

You have ${topCopyData.length} individual ads to cluster. Your job is to assign each ad to a category and return a mapping.

**WHAT TO DO:**
1. **EACH AD MUST BE ASSIGNED TO A CATEGORY** - No ad left behind
2. **Create 3-15 broad categories** that can accommodate ALL ads (optimal range for detailed analysis)
3. **Map each ad index to a category_id** in the ad_category_mapping
4. **Aim for 100% coverage** - all ${topCopyData.length} ads must be assigned to categories

**CLUSTERING APPROACH:**
- Use broad, inclusive themes
- Group ads even with minimal similarity (single word, tone, or context)
- Create catch-all categories for any remaining ads
- Force 100% coverage - every ad MUST be in a category

**REQUIRED OUTPUT STRUCTURE:**
Return categories list and mapping:
- categories: Array of category objects with category_id, theme_name, description
- ad_category_mapping: Object mapping ad_index to category_id
- insights: Array of key insights about the clustering
- recommendations: Array of actionable recommendations

**CATEGORY STRUCTURE:**
Each category must have:
- category_id: unique integer identifier (0, 1, 2, etc.)
- theme_name: broad theme description
- description: what this category represents

**EXAMPLE OUTPUT FORMAT:**
\`\`\`json
{
  "categories": [
    {
      "category_id": 0,
      "theme_name": "Product Benefits & Features",
      "description": "Ads focusing on product functionality and benefits"
    },
    {
      "category_id": 1,
      "theme_name": "Urgency & Scarcity",
      "description": "Copy focusing on limited time offers and scarcity"
    }
  ],
  "ad_category_mapping": {
    "0": 0,
    "1": 0,
    "2": 1,
    "3": 1,
    "4": 0
  },
  "insights": [
    "Outlier: 'Problem-Solution' copy achieves 3.2x higher ROAS (4.8x vs 1.5x average) despite lower CTR",
    "Anomaly: Ads with 50+ word copy outperform short copy by 40% ROAS, challenging conventional best practices"
  ],
  "recommendations": [
    "Scale the 'Problem-Solution' format from top performer - potential 200% ROAS lift",
    "Test longer copy formats (40-60 words) on current short-copy campaigns showing <2x ROAS"
  ]
}
\`\`\`

**COPY EXAMPLE SELECTION RULES:**
1. PRIORITIZE ads with hasAsset=true (those with actual images/videos)
2. Select 3-5 examples per cluster (not just 1-2)
3. If no ads with assets available, select highest performing ads in cluster
4. Include variety in copy styles within each cluster

**MANDATORY REQUIREMENTS:**
- ✅ Include ALL ${topCopyData.length} ads in the mapping
- ✅ Each ad must be assigned to exactly one category
- ✅ Map ad_index to category_id for every ad
- ✅ Use broad, inclusive themes to accommodate all ads
- ✅ Create catch-all categories if needed
- ✅ NO AD left behind - force clustering if needed

Copy Content Data: ${JSON.stringify(copyAnalysisData, null, 2)}

Please provide a structured analysis with 3-15 categories (optimal range for detailed analysis) and map every single ad to a category. The response must include the categories list and complete ad-to-category mapping.`;
      
      const requestInfo = {
        userAgent: `BatchScript/1.0${retryCount > 0 ? ` (Retry ${retryCount})` : ''}`,
        ipAddress: '127.0.0.1',
        chatHistory: [],
        dateRange: null,
        accountId: accountId
      };
      
      // Use analyzeDataWithLLM instead of processChatMessage
      const result = await ChatService.analyzeDataWithLLM(clusteringMessage, 'copy_content_clustering_analysis', requestInfo);
      
      const duration = Date.now() - startTime;
      
      // Check for success - clusters can be in result.data or result directly
      const clusterData = result?.data || result;
      const hasValidClusters = clusterData && clusterData.clusters && Array.isArray(clusterData.clusters) && clusterData.clusters.length > 0;
      
      if (result && !result.error && hasValidClusters) {
        console.log(`   ✅ LLM analysis completed in ${(duration / 1000).toFixed(1)}s`);
        console.log(`   📊 Generated ${clusterData.clusters.length} clusters with ${clusterData.insights?.length || 0} insights`);
        
        console.log(`   🔗 Post-processing clusters with asset URLs and performance data...`);
        
        // Post-process clusters to add asset URLs and performance data (same as frontend)
        const processedClusters = clusterData.clusters.map(cluster => {
          if (!cluster.ads || !Array.isArray(cluster.ads) || cluster.ads.length === 0) {
            return cluster;
          }

          // Find actual ad data for ads in this cluster
          const clusterAdData = cluster.ads.map(adName => 
            topCopyData.find(ad => ad.ad_name === adName)
          ).filter(ad => ad); // Remove any undefined entries

          if (clusterAdData.length === 0) {
            return cluster;
          }

          // Recalculate performance metrics from actual ad data
          const totalSpend = clusterAdData.reduce((sum, ad) => sum + parseFloat(ad.total_spend || 0), 0);
          const totalRevenue = clusterAdData.reduce((sum, ad) => sum + parseFloat(ad.total_revenue || 0), 0);
          const totalImpressions = clusterAdData.reduce((sum, ad) => sum + parseFloat(ad.total_impressions || 0), 0);
          const totalClicks = clusterAdData.reduce((sum, ad) => sum + parseFloat(ad.total_clicks || 0), 0);
          const totalConversions = clusterAdData.reduce((sum, ad) => sum + parseFloat(ad.total_conversions || 0), 0);

          // Calculate averages and rates
          const avgRoas = totalSpend > 0 ? totalRevenue / totalSpend : 0;
          const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
          const avgCvr = totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;

          // Post-process copy examples with asset URLs and performance (same logic as frontend)
          const processedCopyExamples = cluster.copy_examples?.map(example => {
            // Try exact match first
            let actualAdData = topCopyData.find(ad => ad.ad_name === example.ad_name);
            
            // If exact match fails, try partial matching (LLM often returns prefixes)
            if (!actualAdData) {
              const exampleName = example.ad_name.toLowerCase();
              actualAdData = topCopyData.find(ad => {
                const adName = ad.ad_name.toLowerCase();
                // Try multiple partial matching strategies
                return (
                  adName.includes(exampleName) ||  // LLM name is substring of actual name
                  exampleName.includes(adName) ||  // Actual name is substring of LLM name
                  adName.startsWith(exampleName) || // LLM name is prefix of actual name
                  exampleName.startsWith(adName)    // Actual name is prefix of LLM name
                );
              });
            }
            
            // If still no match, try fuzzy matching on first few words
            if (!actualAdData) {
              const exampleWords = example.ad_name.toLowerCase().split(/[\s\-_]+/).filter(w => w.length > 2);
              if (exampleWords.length > 0) {
                actualAdData = topCopyData.find(ad => {
                  const adWords = ad.ad_name.toLowerCase().split(/[\s\-_]+/);
                  // Match if first 2-3 significant words match
                  const matchCount = exampleWords.slice(0, 3).filter(word => 
                    adWords.some(adWord => adWord.includes(word) || word.includes(adWord))
                  ).length;
                  return matchCount >= Math.min(2, exampleWords.length);
                });
              }
            }
            
            return {
              ...example,
              // Update ad_name with the actual matched name for display
              ad_name: actualAdData ? actualAdData.ad_name : example.ad_name,
              performance: actualAdData ? {
                roas: actualAdData.roas ? parseFloat(actualAdData.roas) : null,
                ctr: actualAdData.ctr ? parseFloat(actualAdData.ctr) : null,
                cvr: actualAdData.cvr ? parseFloat(actualAdData.cvr) : null,
                spend: actualAdData.total_spend ? parseFloat(actualAdData.total_spend) : null,
                impressions: actualAdData.total_impressions ? parseInt(actualAdData.total_impressions) : null,
                conversions: actualAdData.total_conversions ? parseInt(actualAdData.total_conversions) : null
              } : {
                roas: null,
                ctr: null, 
                cvr: null,
                spend: null,
                impressions: null,
                conversions: null
              }
            };
          }) || [];

          return {
            ...cluster,
            performance: {
              avg_roas: parseFloat(avgRoas.toFixed(2)),
              avg_ctr: parseFloat(avgCtr.toFixed(2)),
              avg_cvr: avgCvr > 0 ? parseFloat(avgCvr.toFixed(2)) : null,
              total_spend: parseFloat(totalSpend.toFixed(2)),
              total_revenue: parseFloat(totalRevenue.toFixed(2)),
              total_impressions: totalImpressions,
              total_clicks: totalClicks,
              total_conversions: totalConversions,
              ads_count: clusterAdData.length
            },
            copy_examples: processedCopyExamples
          };
        });

        // Filter out clusters without assets for better copy analytics (same as frontend)
        const clustersWithAssets = processedClusters.filter(cluster => {
          // Check if cluster has copy examples with assets
          const hasAssetExamples = cluster.copy_examples && cluster.copy_examples.some(ex => ex.hasAsset);
          return hasAssetExamples;
        });

        console.log(`   🖼️  Filtered clusters: ${processedClusters.length} → ${clustersWithAssets.length} (kept only clusters with asset examples)`);
        
        // Send corrected metrics back to LLM for insight revision (same as frontend)
        let revisedInsights = clusterData.insights || [];
        let revisedRecommendations = clusterData.recommendations || [];

        if (clustersWithAssets.length > 0) {
          try {
            console.log(`   🔄 Revising insights and recommendations with corrected metrics...`);
            
            const revisionData = {
              clusters: clustersWithAssets.map(cluster => ({
                theme_name: cluster.theme_name,
                description: cluster.description,
                ads_count: cluster.ads?.length || 0,
                performance: cluster.performance,
                top_examples: cluster.copy_examples?.slice(0, 3).map(ex => ({
                  ad_name: ex.ad_name,
                  performance: ex.performance
                })) || []
              }))
            };

            const revisionMessage = `Based on these CORRECTED cluster performance metrics, revise the insights and recommendations to ensure accuracy:

CORRECTED CLUSTER DATA:
${JSON.stringify(revisionData, null, 2)}

ORIGINAL INSIGHTS:
${revisedInsights.map((insight, i) => `${i+1}. ${insight}`).join('\n')}

ORIGINAL RECOMMENDATIONS:
${revisedRecommendations.map((rec, i) => `${i+1}. ${rec}`).join('\n')}

Please provide ONLY a JSON response with:
{
  "insights": [...], // Revised insights using CORRECTED performance numbers
  "recommendations": [...] // Revised recommendations using CORRECTED performance numbers
}

Ensure all performance numbers (ROAS, CTR, CVR, spend) in insights and recommendations match the corrected cluster data above.`;

            const revisionRequestInfo = {
              userAgent: `BatchScript/1.0 Revision`,
              ipAddress: '127.0.0.1',
              chatHistory: [],
              dateRange: null,
              accountId: accountId
            };

            const revisionResponse = await ChatService.analyzeDataWithLLM(revisionMessage, 'insight_revision', revisionRequestInfo);

            if (revisionResponse?.data && revisionResponse.data.insights && revisionResponse.data.recommendations) {
              revisedInsights = revisionResponse.data.insights;
              revisedRecommendations = revisionResponse.data.recommendations;
              console.log(`   ✅ Successfully revised insights and recommendations with corrected metrics`);
            } else if (revisionResponse && revisionResponse.insights && revisionResponse.recommendations) {
              // Handle case where data is at top level
              revisedInsights = revisionResponse.insights;
              revisedRecommendations = revisionResponse.recommendations;
              console.log(`   ✅ Successfully revised insights and recommendations with corrected metrics`);
            } else {
              console.log(`   ⚠️  Revision failed, using original insights and recommendations`);
            }
          } catch (revisionError) {
            console.log(`   ⚠️  Failed to revise insights, using original: ${revisionError.message}`);
          }
        }
        
        const finalData = {
          clusters: clustersWithAssets,
          insights: revisedInsights,
          recommendations: revisedRecommendations,
          copyThemes: clusterData.copyThemes || [],
          performancePatterns: clusterData.performancePatterns || [],
          totalSamples: topCopyData.length,
          rawCopyData: copyContentData, // ← This contains asset URLs for frontend lookup
          clusterPerformance: [],
          adToClusterMapping: {},
          analysisTimestamp: new Date().toISOString(),
          rawResponse: result.rawResponse || 'No raw response'
        };
        
        console.log(`   🔗 rawCopyData contains ${copyContentData.length} ads for frontend asset lookup`);
        
        // Cache the processed result
        await this.cacheResult(accountId, finalData, duration);
        
        return {
          success: true,
          duration: duration,
          data: finalData
        };
      } else {
        console.log(`   ❌ Analysis failed: ${result?.error || 'No valid clusters generated'}`);
        console.log(`   🔍 Debug - Result structure:`, {
          hasResult: !!result,
          hasError: !!result?.error,
          hasData: !!result?.data,
          hasClusters: !!(result?.clusters || result?.data?.clusters),
          clusterCount: (result?.clusters?.length || result?.data?.clusters?.length || 0)
        });
        return {
          success: false,
          error: result?.error || 'No valid clusters generated'
        };
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      console.log(`   ❌ Request failed: ${error.message}`);
      
      // Handle specific timeout errors with retry logic
      if (error.message.includes('Request timed out') || error.message.includes('timeout')) {
        console.log(`   ⏱️  Analysis timed out after ${(duration / 1000).toFixed(1)}s`);
        
        if (retryCount < maxRetries) {
          console.log(`   🔄 Retrying in 10 seconds... (${retryCount + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, 10000));
          return await this.runCopyThemeAnalysis(accountId, retryCount + 1);
        } else {
          console.log(`   💥 Max retries reached - giving up on this account`);
          return { success: false, error: `Analysis timed out after ${maxRetries + 1} attempts` };
        }
      }
      
      return { success: false, error: error.message };
    }
  }

  async cacheResult(accountId, result, generationTimeMs) {
    try {
      // Store the result in cache for future use
      const query = `
        INSERT INTO t_daily_analysis_cache 
        (account_id, analysis_type, date_range_days, ad_name_filter, analysis_data, generation_time_ms, data_size_bytes)
        VALUES ($1, $2, $3, NULL, $4, $5, $6)
        ON CONFLICT (account_id, analysis_type, analysis_date, date_range_days, ad_name_filter) 
        DO UPDATE SET 
          analysis_data = EXCLUDED.analysis_data,
          generation_time_ms = EXCLUDED.generation_time_ms,
          data_size_bytes = EXCLUDED.data_size_bytes,
          created_at = NOW(),
          access_count = 1,
          last_accessed = NOW()
      `;
      
      const analysisDataStr = JSON.stringify(result);
      const dataSizeBytes = analysisDataStr.length;
      
      await pool.query(query, [
        accountId,
        'copy_theme_analysis',
        DEFAULT_DATE_RANGE_DAYS,
        analysisDataStr,
        generationTimeMs,
        dataSizeBytes
      ]);
      
      console.log(`   💾 Cached result (${Math.round(dataSizeBytes/1024)}KB)`);
    } catch (error) {
      console.log(`   ⚠️  Failed to cache result: ${error.message}`);
    }
  }

  async processAccount(account, index, total, batchId = '') {
    const { raw_account_id: accountId, account_name: accountName } = account;
    
    console.log(`\n📊 ${batchId}Processing ${index + 1}/${total}: ${accountId}`);
    console.log(`   📈 Account: ${accountName || 'Unknown'}`);
    console.log(`   💰 Spend: $${parseFloat(account.total_spend).toLocaleString()}`);
    console.log(`   📱 Ads: ${account.total_ads} total, ${account.ads_with_content} with content, ${account.ads_with_assets} with assets`);
    console.log(`   📈 Performance: ${account.ctr}% CTR, ${account.cvr}% CVR`);
    
    try {
      // Check if we already have cached results
      if (skipCache) {
        console.log(`   🔄 Checking for existing cache...`);
        const cachedResult = await this.checkExistingCache(accountId);
        if (cachedResult) {
          console.log(`   ⏭️  Skipping - already cached (created: ${cachedResult.metadata?.cached_at})`);
          this.skippedAccounts++;
          return;
        }
      }

      // Run the analysis
      const result = await this.runCopyThemeAnalysis(accountId);
      
      if (result.success) {
        this.successfulAccounts++;
        console.log(`   🎉 Success - clusters generated and cached`);
      } else {
        this.failedAccounts++;
        console.log(`   💥 Failed: ${result.error}`);
      }
      
    } catch (error) {
      this.failedAccounts++;
      console.log(`   💥 Unexpected error: ${error.message}`);
    }
    
    this.processedAccounts++;
  }

  async processAccountsSequential(accounts) {
    for (let i = 0; i < accounts.length; i++) {
      await this.processAccount(accounts[i], i, accounts.length);
      
      // Small delay between accounts to prevent overwhelming the system
      if (i < accounts.length - 1) {
        console.log('   ⏳ Waiting 2 seconds before next account...');
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }

  async processAccountsParallel(accounts, concurrency) {
    // Split accounts into batches for parallel processing
    const batches = [];
    for (let i = 0; i < accounts.length; i += concurrency) {
      batches.push(accounts.slice(i, i + concurrency));
    }

    console.log(`   📦 Split ${accounts.length} accounts into ${batches.length} batches of ${concurrency} each`);

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      const batchStartIndex = batchIndex * concurrency;
      
      console.log(`\n🔄 Processing batch ${batchIndex + 1}/${batches.length} (${batch.length} accounts)...`);
      
      // Process accounts in current batch concurrently
      const batchPromises = batch.map((account, indexInBatch) => {
        const globalIndex = batchStartIndex + indexInBatch;
        const batchId = `[Batch ${batchIndex + 1}/${batches.length}] `;
        
        return this.processAccount(account, globalIndex, accounts.length, batchId)
          .catch(error => {
            // Handle individual account failures without stopping the batch
            console.error(`   💥 Account ${account.raw_account_id} failed in parallel batch:`, error.message);
            this.failedAccounts++;
            return { success: false, error: error.message, accountId: account.raw_account_id };
          });
      });

      // Wait for all accounts in current batch to complete
      const batchResults = await Promise.allSettled(batchPromises);
      
      // Log batch completion
      const batchSuccesses = batchResults.filter(r => r.status === 'fulfilled').length;
      const batchFailures = batchResults.filter(r => r.status === 'rejected').length;
      console.log(`   ✅ Batch ${batchIndex + 1} completed: ${batchSuccesses} successful, ${batchFailures} failed`);
      
      // Add delay between batches to prevent overwhelming the system
      if (batchIndex < batches.length - 1) {
        console.log(`   ⏳ Waiting 5 seconds before next batch...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
  }

  async run() {
    try {
      console.log('🚀 Starting Batch Copy Theme Clustering');
      console.log('==========================================');
      console.log(`📅 Date Range: Last ${DEFAULT_DATE_RANGE_DAYS} days`);
      console.log(`💰 Min Spend Threshold: $${MIN_SPEND_THRESHOLD}`);
      console.log(`📝 Min Ads with Content: ${MIN_ADS_WITH_CONTENT}`);
      console.log(`🔄 Mode: ${dryRun ? 'DRY RUN' : 'LIVE PROCESSING'}`);
      console.log(`💾 Cache Strategy: ${skipCache ? 'Skip cached accounts' : 'Process all accounts'}`);
      console.log(`⚡ Processing Mode: ${parallelCount > 1 ? `${parallelCount} parallel` : 'Sequential'}`);
      if (maxAccounts) console.log(`🔢 Max Accounts: ${maxAccounts}`);
      console.log('');

      // Get active accounts
      const accounts = await this.getActiveAccounts();
      
      if (accounts.length === 0) {
        console.log('❌ No active accounts found matching criteria');
        return;
      }

      console.log(`✅ Found ${accounts.length} accounts to process:`);
      accounts.forEach((account, index) => {
        console.log(`   ${index + 1}. ${account.raw_account_id} - ${account.account_name || 'Unknown'} ($${parseFloat(account.total_spend).toLocaleString()} spend, ${account.ads_with_content} ads with content)`);
      });

      if (dryRun) {
        console.log('\n🏁 DRY RUN COMPLETE - No processing performed');
        console.log('   Run without --dry-run flag to execute the analysis');
        return;
      }

      // Process accounts (parallel or sequential based on settings)
      if (parallelCount > 1 && accounts.length > 1) {
        console.log(`\n🔄 Starting parallel batch processing (${parallelCount} concurrent)...`);
        await this.processAccountsParallel(accounts, parallelCount);
      } else {
        console.log('\n🔄 Starting sequential batch processing...');
        await this.processAccountsSequential(accounts);
      }

      // Final summary
      const totalTime = Date.now() - this.startTime;
      console.log('\n🏁 BATCH PROCESSING COMPLETE');
      console.log('===============================');
      console.log(`⏱️  Total Time: ${(totalTime / 1000 / 60).toFixed(1)} minutes`);
      console.log(`📊 Accounts Processed: ${this.processedAccounts}`);
      console.log(`✅ Successful: ${this.successfulAccounts}`);
      console.log(`❌ Failed: ${this.failedAccounts}`);
      if (this.skippedAccounts > 0) {
        console.log(`⏭️  Skipped (cached): ${this.skippedAccounts}`);
      }
      console.log(`📈 Success Rate: ${((this.successfulAccounts / Math.max(1, this.processedAccounts)) * 100).toFixed(1)}%`);
      
      if (this.successfulAccounts > 0) {
        console.log('\n💡 Next Steps:');
        console.log('   - Copy theme analyses are now cached and available in the dashboard');
        console.log('   - Users can access insights through the Copy & Theme Analysis tab');
        console.log('   - Cache will auto-refresh daily or when manually cleared');
      }

    } catch (error) {
      console.error('\n💥 Batch processing failed:', error.message);
      console.error('Stack:', error.stack);
    } finally {
      await pool.end();
    }
  }
}

// Show help if requested
if (args.includes('--help') || args.includes('-h')) {
  console.log(`
Batch Copy Theme Clustering Script

Usage: node scripts/batch-copy-theme-clustering.js [options]

Options:
  --dry-run              Show accounts that would be processed without running analysis
  --account-id=<ID>      Process only specific account (e.g., --account-id=act_123456)  
  --max-accounts=<N>     Limit number of accounts to process (e.g., --max-accounts=5)
  --skip-cache           Skip accounts that already have cached results
  --parallel=<N>         Process N accounts in parallel (default: 1, max: 5)
  --help, -h             Show this help message

Examples:
  node scripts/batch-copy-theme-clustering.js --dry-run
  node scripts/batch-copy-theme-clustering.js --max-accounts=3
  node scripts/batch-copy-theme-clustering.js --account-id=act_123456
  node scripts/batch-copy-theme-clustering.js --skip-cache
  node scripts/batch-copy-theme-clustering.js --parallel=3 --max-accounts=9
  node scripts/batch-copy-theme-clustering.js --parallel=2 --skip-cache

The script will:
1. Find all active ad accounts with recent spend and creative content
2. Run 7-day copy theme clustering analysis for each account  
3. Cache results for faster dashboard loading
4. Provide detailed progress and summary reports
`);
  process.exit(0);
}

// Run the batch processing
const batch = new CopyThemeClusteringBatch();
batch.run().catch(console.error);
