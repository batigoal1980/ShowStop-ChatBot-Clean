const express = require('express');
const { Pool } = require('pg');
const router = express.Router();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

/**
 * Analyze feature combinations for maximum revenue correlation
 */
router.get('/feature-combinations', async (req, res) => {
  try {
    const { 
      days = '90', 
      startDate, 
      endDate,
      minSpend = 50,
      minImpressions = 100,
      analysisType = 'video', // 'video', 'image', or 'all'
      correlationMetric = 'revenue', // 'revenue', 'roas', 'ctr', 'spend'
      adNameFilterKeywords,
      adNameFilterLogic,
      adNameFilterMode
    } = req.query;
    
    const accountId = req.headers['x-account-id'] || 'act_1000000000000002';
    
    // Ensure days is a valid number
    const validDays = parseInt(days) || 90;
    
    // Parse ad name filter if provided
    let adNameFilter = null;
    if (adNameFilterKeywords) {
      try {
        const keywords = JSON.parse(adNameFilterKeywords);
        if (Array.isArray(keywords) && keywords.length > 0) {
          adNameFilter = {
            keywords,
            logic: adNameFilterLogic || 'AND',
            mode: adNameFilterMode || 'include'
          };
          console.log('✅ Backend received ad name filter:', adNameFilter);
        }
      } catch (e) {
        console.error('❌ Failed to parse adNameFilterKeywords:', e);
      }
    }
    
    // Build date range filter
    let dateFilter = '';
    const hasCustomRange = !!(startDate && endDate);
    if (hasCustomRange) {
      dateFilter = `AND ap.date >= '${startDate}' AND ap.date <= '${endDate}'`;
      console.log('🔍 Feature Analysis Parameters (CUSTOM date range):', {
        startDate,
        endDate,
        minSpend,
        minImpressions,
        analysisType,
        correlationMetric,
        adNameFilter
      });
    } else {
      // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
      dateFilter = `AND ap.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${validDays} days'`;
      console.log('🔍 Feature Analysis Parameters (PRESET date range):', {
        days: validDays,
        minSpend,
        minImpressions,
        analysisType,
        correlationMetric,
        adNameFilter
      });
    }
    
    // Build media type filter
    let mediaTypeFilter = '';
    if (analysisType === 'video') {
      mediaTypeFilter = 'AND vl.raw_asset_id IS NOT NULL';
    } else if (analysisType === 'image') {
      mediaTypeFilter = 'AND il.raw_asset_id IS NOT NULL';
    }
    
    // Build ad name filter
    let adNameFilterSQL = '';
    if (adNameFilter && adNameFilter.keywords.length > 0) {
      const { keywords, logic, mode } = adNameFilter;
      const operator = logic === 'AND' ? 'AND' : 'OR';
      const conditions = keywords.map(keyword => {
        // Use ILIKE for case-insensitive matching
        return `a.name ILIKE '%${keyword}%'`;
      });
      
      const combinedCondition = conditions.join(` ${operator} `);
      
      if (mode === 'include') {
        adNameFilterSQL = `AND (${combinedCondition})`;
      } else {
        adNameFilterSQL = `AND NOT (${combinedCondition})`;
      }
      
      console.log('✅ Backend ad name filter SQL:', adNameFilterSQL);
    }
    
    console.log('🔍 Media Type Filter Applied:', {
      analysisType,
      mediaTypeFilter,
      adNameFilterSQL
    });
    
    const query = `
      WITH ad_performance AS (
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          SUM(ap.spend) as total_spend,
          SUM(ap.impressions) as total_impressions,
          SUM(ap.clicks) as total_clicks,
          SUM(ap.conversions) as total_conversions,
          SUM(ap.purchases) as total_purchases,
          SUM(ap.purchase_value) as total_revenue,
          CASE 
            WHEN SUM(ap.spend) > 0 THEN SUM(ap.purchase_value) / SUM(ap.spend)
            ELSE 0 
          END as roas,
          CASE 
            WHEN SUM(ap.impressions) > 0 THEN SUM(ap.clicks)::float / SUM(ap.impressions) * 100
            ELSE 0 
          END as ctr,
          CASE 
            WHEN SUM(ap.clicks) > 0 THEN SUM(ap.conversions)::float / SUM(ap.clicks) * 100
            ELSE 0 
          END as cvr,
          CASE 
            WHEN SUM(ap.purchases) > 0 THEN SUM(ap.spend)::float / SUM(ap.purchases)
            ELSE 0 
          END as cpa
        FROM t_ad a
        JOIN t_ad_daily_performance ap ON a.raw_ad_id = ap.raw_ad_id
        WHERE a.raw_account_id = $1
          ${dateFilter}
          ${adNameFilterSQL}
        GROUP BY a.raw_ad_id, a.name
        HAVING SUM(ap.spend) > 0 AND SUM(ap.impressions) > 0
      ),
      ad_features AS (
        SELECT 
          ap.raw_ad_id,
          ap.ad_name,
          ap.total_revenue,
          ap.total_spend,
          ap.total_impressions,
          ap.total_clicks,
          ap.total_purchases,
          ap.roas,
          ap.ctr,
          ap.cvr,
          ap.cpa,
          -- Video features
          vl.video_ad_type,
          vl.video_product_category,
          vl.video_value_proposition,
          vl.cf_dominant_color,
          vl.cf_lighting,
          vl.cf_voice_presence,
          vl.cf_talent_gender,
          vl.cf_talent_age_range,
          vl.cf_talent_quantity,
          vl.cf_talent_actions,
          vl.cf_music_presence,
          vl.cf_music_tempo,
          vl.cf_text_overlay_presence,
          vl.cf_text_weight,
          vl.cf_brand_elements,
          vl.cf_transition_effects,
          vl.cf_camera_work,
          vl.cf_content_category,
          -- Image features (for comparison)
          il.f_ad_type,
          il.f_product_category,
          il.f_dominant_color,
          il.f_setting,
          il.f_talent_gender,
          il.f_talent_age_range,
          il.f_talent_quantity,
          il.f_talent_actions,
          il.f_text_weight,
          il.f_brand_elements,
          il.f_lighting,
          il.f_camera_work,
          il.f_content_category,
          -- Asset URLs for preview
          il.url as image_url,
          vl.url as video_url
        FROM ad_performance ap
        LEFT JOIN t_ad a ON ap.raw_ad_id = a.raw_ad_id
        LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
        LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
        WHERE 1=1
          ${mediaTypeFilter}
      )
      SELECT * FROM ad_features
      WHERE total_spend >= $2
        ${correlationMetric === 'cpa' ? 'AND cpa > 0' : ''}
      ORDER BY ${getOrderByField(correlationMetric)} ${correlationMetric === 'cpa' ? 'ASC' : 'DESC'};
    `;

    console.log('🔍 Feature Analysis Debug:', {
      accountId,
      days: validDays,
      minSpend,
      minImpressions,
      analysisType,
      correlationMetric,
      dateFilter,
      mediaTypeFilter
    });
    
    const result = await pool.query(query, [accountId, minSpend]);
    
    console.log('📊 Query result:', {
      rowsReturned: result.rows.length,
      sampleData: result.rows.slice(0, 2),
      sampleAdNames: result.rows.slice(0, 3).map(row => ({
        raw_ad_id: row.raw_ad_id,
        ad_name: row.ad_name,
        hasAdName: !!row.ad_name
      })),
      mediaTypes: {
        videoAds: result.rows.filter(row => row.video_url).length,
        imageAds: result.rows.filter(row => row.image_url).length,
        bothAds: result.rows.filter(row => row.video_url && row.image_url).length
      }
    });
    
    // Debug: Get total count before filtering
    const debugQuery = `
      SELECT COUNT(DISTINCT a.raw_ad_id) as total_ads_with_performance
      FROM t_ad a
      JOIN t_ad_daily_performance ap ON a.raw_ad_id = ap.raw_ad_id
      WHERE a.raw_account_id = $1
        ${dateFilter}
    `;
    const debugResult = await pool.query(debugQuery, [accountId]);
    
    // Debug: Get count after basic filtering (spend > 0 and impressions > 0)
    const debugQuery2 = `
      SELECT COUNT(DISTINCT a.raw_ad_id) as total_ads_after_basic_filtering
      FROM t_ad a
      JOIN t_ad_daily_performance ap ON a.raw_ad_id = ap.raw_ad_id
      WHERE a.raw_account_id = $1
        ${dateFilter}
      GROUP BY a.raw_ad_id
      HAVING SUM(ap.spend) > 0 AND SUM(ap.impressions) > 0
    `;
    const debugResult2 = await pool.query(debugQuery2, [accountId]);
    
    // Debug: Get count after revenue filtering
    const debugQuery3 = `
      WITH ad_performance AS (
        SELECT 
          a.raw_ad_id,
          SUM(ap.purchase_value) as total_revenue
        FROM t_ad a
        JOIN t_ad_daily_performance ap ON a.raw_ad_id = ap.raw_ad_id
        WHERE a.raw_account_id = $1
          ${dateFilter}
        GROUP BY a.raw_ad_id
        HAVING SUM(ap.spend) > 0 AND SUM(ap.impressions) > 0
      )
      SELECT COUNT(*) as total_ads_with_revenue
      FROM ad_performance
      WHERE total_revenue > 0
    `;
    const debugResult3 = await pool.query(debugQuery3, [accountId]);
    
    if (result.rows.length === 0) {
      return res.json({
        success: true,
        data: [],
        message: 'No ads found matching criteria',
        analysis: {
          totalAds: 0,
          avgRevenue: 0,
          topFeatures: [],
          bottomFeatures: []
        }
      });
    }

    // Debug: Log the raw ROAS ranges from the data
    const roasValues = result.rows.map(ad => parseFloat(ad.roas)).filter(roas => !isNaN(roas));
    roasValues.sort((a, b) => a - b);
    console.log('🔍 Raw ROAS Data:', {
      totalAds: result.rows.length,
      roasRange: `${roasValues[0]} to ${roasValues[roasValues.length - 1]}`,
      bottom10: roasValues.slice(0, 10),
      top10: roasValues.slice(-10)
    });
    
    // Perform feature combination analysis
    const analysis = analyzeFeatureCombinations(result.rows, analysisType, correlationMetric);
    
    // Debug: Log the ROAS ranges
    console.log('🔍 Analysis Results:', {
      totalCombinations: analysis.singleFeatures.length + analysis.featurePairs.length + analysis.featureTriples.length,
      singleFeaturesRange: analysis.singleFeatures.length > 0 ? 
        `${analysis.singleFeatures[analysis.singleFeatures.length - 1].avgMetric} to ${analysis.singleFeatures[0].avgMetric}` : 'none',
      featurePairsRange: analysis.featurePairs.length > 0 ? 
        `${analysis.featurePairs[analysis.featurePairs.length - 1].avgMetric} to ${analysis.featurePairs[0].avgMetric}` : 'none',
      featureTriplesRange: analysis.featureTriples.length > 0 ? 
        `${analysis.featureTriples[analysis.featureTriples.length - 1].avgMetric} to ${analysis.featureTriples[0].avgMetric}` : 'none'
    });
    
    res.json({
      success: true,
      data: result.rows,
      analysis: analysis,
      metadata: {
        totalAds: result.rows.length,
        totalAdsWithPerformance: debugResult.rows[0].total_ads_with_performance,
        totalAdsAfterThresholds: debugResult2.rows.length,
        totalAdsWithRevenue: debugResult3.rows[0].total_ads_with_revenue,
        analysisType,
        dateRange: validDays,
        minSpend,
        minImpressions,
        filters: {
          dateFilter,
          mediaTypeFilter,
          minSpendThreshold: minSpend,
          minImpressionsThreshold: minImpressions
        }
      }
    });

  } catch (error) {
    console.error('Feature analysis error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to analyze feature combinations',
      details: error.message
    });
  }
});

/**
 * Analyze feature combinations and their correlation with selected metric
 */
function analyzeFeatureCombinations(ads, analysisType, correlationMetric = 'revenue') {
  const features = analysisType === 'video' ? getVideoFeatures() : 
                  analysisType === 'image' ? getImageFeatures() : 
                  [...getVideoFeatures(), ...getImageFeatures()];
  
  const usedAdIds = new Set(); // Shared across all analysis functions for diversity
  
  console.log('🔍 Starting feature analysis with shared usedAdIds set');
  
  // Single feature analysis
  const singleFeatureAnalysis = analyzeSingleFeatures(ads, features, correlationMetric, usedAdIds);
  console.log('📊 Single features completed, usedAdIds size:', usedAdIds.size);
  
  // Feature pair analysis
  const pairAnalysis = analyzeFeaturePairs(ads, features, correlationMetric, usedAdIds);
  console.log('📊 Feature pairs completed, usedAdIds size:', usedAdIds.size);
  
  // Feature triple analysis
  const tripleAnalysis = analyzeFeatureTriples(ads, features, correlationMetric, usedAdIds);
  console.log('📊 Feature triples completed, usedAdIds size:', usedAdIds.size);
  
  // Debug: Check for duplicate ads across all analysis types
  const allExampleAds = [
    ...singleFeatureAnalysis.map(r => r.exampleAd?.raw_ad_id).filter(Boolean),
    ...pairAnalysis.map(r => r.exampleAd?.raw_ad_id).filter(Boolean),
    ...tripleAnalysis.map(r => r.exampleAd?.raw_ad_id).filter(Boolean)
  ];
  
  const uniqueAdIds = new Set(allExampleAds);
  const duplicateCount = allExampleAds.length - uniqueAdIds.size;
  
  console.log('🔍 Duplicate analysis:', {
    totalExampleAds: allExampleAds.length,
    uniqueAdIds: uniqueAdIds.size,
    duplicateCount: duplicateCount,
    duplicatePercentage: Math.round((duplicateCount / allExampleAds.length) * 100) + '%'
  });
  
  if (duplicateCount > 0) {
    console.log('⚠️ Duplicate ad IDs found:', allExampleAds.filter((id, index) => allExampleAds.indexOf(id) !== index));
  }

  return {
    totalAds: ads.length,
    avgMetric: calculateAverageMetric(ads, correlationMetric),
    singleFeatures: singleFeatureAnalysis,
    featurePairs: pairAnalysis,
    featureTriples: tripleAnalysis,
    insights: generateInsights(singleFeatureAnalysis, pairAnalysis, tripleAnalysis, correlationMetric)
  };
}

function getVideoFeatures() {
  return [
    'video_ad_type', 'video_product_category', 'video_value_proposition',
    'cf_dominant_color', 'cf_lighting', 'cf_voice_presence',
    'cf_talent_gender', 'cf_talent_age_range', 'cf_talent_quantity',
    'cf_talent_actions', 'cf_music_presence', 'cf_music_tempo',
    'cf_text_overlay_presence', 'cf_text_weight', 'cf_brand_elements',
    'cf_transition_effects', 'cf_camera_work', 'cf_content_category'
  ];
}

function getImageFeatures() {
  return [
    'f_ad_type', 'f_product_category', 'f_dominant_color', 'f_setting',
    'f_talent_gender', 'f_talent_age_range', 'f_talent_quantity',
    'f_talent_actions', 'f_text_weight', 'f_brand_elements',
    'f_lighting', 'f_camera_work', 'f_content_category'
  ];
}

function analyzeSingleFeatures(ads, features, correlationMetric = 'revenue', usedAdIds = new Set()) {
  const results = [];
  const metricField = getMetricField(correlationMetric);
  
  features.forEach(feature => {
    const featureValues = {};
    
    ads.forEach(ad => {
      const value = ad[feature];
      if (value && value !== 'Not Applicable' && value !== 'N/A') {
        if (!featureValues[value]) {
          featureValues[value] = {
            count: 0,
            totalMetric: 0,
            totalSpend: 0,
            totalRevenue: 0,
            totalClicks: 0,
            totalImpressions: 0,
            totalPurchases: 0,
            metrics: [],
            exampleAds: [] // Store multiple ads for diverse selection
          };
        }
        featureValues[value].count++;
        featureValues[value].totalMetric += parseFloat(ad[metricField]);
        featureValues[value].totalSpend += parseFloat(ad.total_spend || 0);
        featureValues[value].totalRevenue += parseFloat(ad.total_revenue || 0);
        featureValues[value].totalClicks += parseFloat(ad.total_clicks || 0);
        featureValues[value].totalImpressions += parseFloat(ad.total_impressions || 0);
        featureValues[value].totalPurchases += parseFloat(ad.total_purchases || 0);
        featureValues[value].metrics.push(parseFloat(ad[metricField]));
        featureValues[value].exampleAds.push(ad);
      }
    });
    
    Object.entries(featureValues).forEach(([value, data]) => {
      if (data.count >= 2) { // Minimum 2 ads for statistical significance
        // Calculate aggregated metrics (weighted by spend/impressions)
        let avgMetric;
        if (correlationMetric === 'roas') {
          // ROAS: sum(revenue) / sum(spend)
          avgMetric = data.totalSpend > 0 ? data.totalRevenue / data.totalSpend : 0;
        } else if (correlationMetric === 'revenue') {
          // Revenue: average revenue per ad
          avgMetric = data.totalRevenue / data.count;
        } else if (correlationMetric === 'ctr') {
          // CTR: average of individual ad CTRs to match what's shown in ad details
          // Using simple average instead of aggregated to match user expectations
          avgMetric = data.metrics.length > 0 
            ? data.metrics.reduce((sum, ctr) => sum + ctr, 0) / data.metrics.length 
            : 0;
        } else if (correlationMetric === 'cpa') {
          // CPA: sum(spend) / sum(purchases)
          avgMetric = data.totalPurchases > 0 ? data.totalSpend / data.totalPurchases : 0;
        } else if (correlationMetric === 'spend') {
          // Spend: average spend per ad
          avgMetric = data.totalSpend / data.count;
        } else {
          // Fallback to simple average for other metrics
          avgMetric = data.totalMetric / data.count;
        }
        
        const medianMetric = data.metrics.sort((a, b) => a - b)[Math.floor(data.metrics.length / 2)];
        
        const exampleAd = selectDiverseExample(data.exampleAds, usedAdIds, correlationMetric);
        
        results.push({
          feature,
          value,
          count: data.count,
          avgMetric: Math.round(avgMetric * 100) / 100,
          medianMetric: Math.round(medianMetric * 100) / 100,
          totalMetric: Math.round(data.totalMetric * 100) / 100,
          totalSpend: Math.round(data.totalSpend * 100) / 100,
          totalRevenue: Math.round(data.totalRevenue * 100) / 100,
          metricRange: {
            min: Math.min(...data.metrics),
            max: Math.max(...data.metrics)
          },
          exampleAd: exampleAd,
          exampleAds: data.exampleAds.slice(0, 3), // Return up to 3 examples for display
          all_ad_ids: data.exampleAds.map(ad => ad.raw_ad_id || ad.ad_id).filter(Boolean) // All ad IDs for time series chart
        });
      }
    });
  });
  
  // For CPA, lower is better, so sort ascending. For others, sort descending.
  const sortedResults = results.sort((a, b) => 
    correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric
  );
  const deduplicatedResults = deduplicateResults(sortedResults, correlationMetric);
  
  // Return top 10 with unique combinations only
  const top10 = [];
  const seenTopCombinations = new Set();
  console.log('🔍 Single - Getting TOP 10 highest performing features');
  
  for (const result of deduplicatedResults) {
    if (top10.length >= 10) break;
    
    const combination = `${result.feature}:${result.value}`;
    
    // Skip if we've already seen this exact combination
    if (seenTopCombinations.has(combination)) {
      console.log('⚠️ Single - Skipping duplicate combination:', combination);
      continue;
    }
    
    seenTopCombinations.add(combination);
    top10.push(result);
    console.log(`✅ Single - Added to top 10 (${top10.length}):`, combination, 'with metric:', result.avgMetric);
  }
  
  console.log('🔍 Single feature analysis final results:', {
    top10Count: top10.length,
    top10Metrics: top10.map(r => ({ feature: r.feature, value: r.value, avgMetric: r.avgMetric }))
  });
  
  return top10;
}

function analyzeFeaturePairs(ads, features, correlationMetric = 'revenue', usedAdIds = new Set()) {
  const results = [];
  const processedPairs = new Set();
  const metricField = getMetricField(correlationMetric);
  
  for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
      const pairKey = `${features[i]}-${features[j]}`;
      if (processedPairs.has(pairKey)) continue;
      processedPairs.add(pairKey);
      
      const combinations = {};
      
      ads.forEach(ad => {
        const value1 = ad[features[i]];
        const value2 = ad[features[j]];
        
        if (value1 && value2 && 
            value1 !== 'Not Applicable' && value1 !== 'N/A' &&
            value2 !== 'Not Applicable' && value2 !== 'N/A') {
          
          const key = `${value1} + ${value2}`;
          if (!combinations[key]) {
            combinations[key] = {
              count: 0,
              totalMetric: 0,
              totalSpend: 0,
              totalRevenue: 0,
              totalClicks: 0,
              totalImpressions: 0,
              totalPurchases: 0,
              metrics: [],
              exampleAds: [] // Store multiple ads for diverse selection
            };
          }
          combinations[key].count++;
          combinations[key].totalMetric += parseFloat(ad[metricField]);
          combinations[key].totalSpend += parseFloat(ad.total_spend || 0);
          combinations[key].totalRevenue += parseFloat(ad.total_revenue || 0);
          combinations[key].totalClicks += parseFloat(ad.total_clicks || 0);
          combinations[key].totalImpressions += parseFloat(ad.total_impressions || 0);
          combinations[key].totalPurchases += parseFloat(ad.total_purchases || 0);
          combinations[key].metrics.push(parseFloat(ad[metricField]));
          combinations[key].exampleAds.push(ad);
        }
      });
      
      // Process each combination only once with proper priority
      const seenCombinations = new Set();
      Object.entries(combinations).forEach(([combination, data]) => {
        // Skip if we've already processed this exact combination
        if (seenCombinations.has(combination)) {
          console.log('⚠️ Skipping duplicate combination in pairs:', combination);
          return;
        }
        seenCombinations.add(combination);
        
        // Calculate aggregated metrics (weighted by spend/impressions)
        let avgMetric;
        if (correlationMetric === 'roas') {
          // ROAS: sum(revenue) / sum(spend)
          avgMetric = data.totalSpend > 0 ? data.totalRevenue / data.totalSpend : 0;
        } else if (correlationMetric === 'revenue') {
          // Revenue: average revenue per ad
          avgMetric = data.totalRevenue / data.count;
        } else if (correlationMetric === 'ctr') {
          // CTR: average of individual ad CTRs to match what's shown in ad details
          // Using simple average instead of aggregated to match user expectations
          avgMetric = data.metrics.length > 0 
            ? data.metrics.reduce((sum, ctr) => sum + ctr, 0) / data.metrics.length 
            : 0;
        } else if (correlationMetric === 'cpa') {
          // CPA: sum(spend) / sum(purchases)
          avgMetric = data.totalPurchases > 0 ? data.totalSpend / data.totalPurchases : 0;
        } else if (correlationMetric === 'spend') {
          // Spend: average spend per ad
          avgMetric = data.totalSpend / data.count;
        } else {
          // Fallback to simple average for other metrics
          avgMetric = data.totalMetric / data.count;
        }
        
        const exampleAd = selectDiverseExample(data.exampleAds, usedAdIds, correlationMetric);
        
        // Check if the combination has different values (more diverse)
        const [value1, value2] = combination.split(' + ');
        const hasDifferentValues = value1 !== value2;
        
        // Determine priority based on count and value diversity
        let priority;
        if (data.count >= 2) {
          priority = hasDifferentValues ? 'high' : 'medium';
        } else {
          priority = 'low';
        }
        
        console.log('✅ Adding unique pair combination:', {
          combination,
          count: data.count,
          avgMetric: Math.round(avgMetric * 100) / 100,
          priority,
          hasDifferentValues
        });
        
        results.push({
          feature1: features[i],
          feature2: features[j],
          combination,
          count: data.count,
          avgMetric: Math.round(avgMetric * 100) / 100,
          totalMetric: Math.round(data.totalMetric * 100) / 100,
          totalSpend: Math.round(data.totalSpend * 100) / 100,
          totalRevenue: Math.round(data.totalRevenue * 100) / 100,
          exampleAd: exampleAd,
          exampleAds: data.exampleAds.slice(0, 3), // Return up to 3 examples for display
          all_ad_ids: data.exampleAds.map(ad => ad.raw_ad_id || ad.ad_id).filter(Boolean), // All ad IDs for time series chart
          priority: priority,
          hasDifferentValues: hasDifferentValues
        });
      });
    }
  }
  
  // Sort by priority first (high > medium > low), then by metric
  const sortedResults = results.sort((a, b) => {
    // First sort by priority (high > medium > low)
    const priorityOrder = { 'high': 3, 'medium': 2, 'low': 1 };
    if (a.priority !== b.priority) {
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    }
    // Then sort by metric (for CPA, lower is better)
    return correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric;
  });
  
  const deduplicatedResults = deduplicateResults(sortedResults, correlationMetric);
  
  // Ensure diversity by limiting results from each priority level
  const highPriorityResults = deduplicatedResults.filter(r => r.priority === 'high').slice(0, 3);
  const mediumPriorityResults = deduplicatedResults.filter(r => r.priority === 'medium').slice(0, 2);
  const lowPriorityResults = deduplicatedResults.filter(r => r.priority === 'low').slice(0, 2);
  
  // Combine and sort by metric (for CPA, lower is better)
  const diverseResults = [...highPriorityResults, ...mediumPriorityResults, ...lowPriorityResults]
    .sort((a, b) => correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric);
  
  // Final check: ensure no duplicates in final results
  const finalUniqueResults = [];
  const finalSeenCombinations = new Set();
  
  for (const result of diverseResults) {
    if (!finalSeenCombinations.has(result.combination)) {
      finalSeenCombinations.add(result.combination);
      finalUniqueResults.push(result);
    } else {
      console.log('⚠️ Final deduplication: removing duplicate combination:', result.combination);
    }
  }
  
  // Split into top and bottom with unique metric values (for CPA, lower is better)
  const sortedUnique = finalUniqueResults.sort((a, b) => 
    correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric
  );
  
  console.log('🔍 Pairs - Starting unique metric selection from', sortedUnique.length, 'results');
  console.log('🔍 Pairs - Sample sorted results:', sortedUnique.slice(0, 10).map(r => ({
    combination: r.combination,
    avgMetric: r.avgMetric,
    count: r.count
  })));
  
  console.log('🔍 Pairs - Total results available:', sortedUnique.length);
  
  // Get TOP 10 with highest metrics (unique combinations only)
  const top10 = [];
  const seenTopCombinations = new Set();
  console.log('🔍 Pairs - Getting TOP 10 highest performing combinations');
  
  for (const result of sortedUnique) {
    if (top10.length >= 10) break;
    
    // Skip if we've already seen this exact combination
    if (seenTopCombinations.has(result.combination)) {
      console.log('⚠️ Pairs - Skipping duplicate combination:', result.combination);
      continue;
    }
    
    seenTopCombinations.add(result.combination);
    top10.push(result);
    console.log(`✅ Pairs - Added to top 10 (${top10.length}):`, result.combination, 'with metric:', result.avgMetric);
  }
  
  console.log('🔍 Pair analysis final results:', {
    totalDiverseResults: diverseResults.length,
    finalUniqueResults: finalUniqueResults.length,
    highPriorityCount: highPriorityResults.length,
    mediumPriorityCount: mediumPriorityResults.length,
    lowPriorityCount: lowPriorityResults.length,
    top10Count: top10.length,
    top10Metrics: top10.map(r => ({ combination: r.combination, avgMetric: r.avgMetric, priority: r.priority, hasDifferentValues: r.hasDifferentValues }))
  });
  
  console.log('🔍 ALL SORTED UNIQUE RESULTS (top to bottom):');
  sortedUnique.forEach((result, index) => {
    console.log(`${index + 1}. ${result.combination} - AVG: ${result.avgMetric}, COUNT: ${result.count}`);
  });
  
  return top10;
}

function analyzeFeatureTriples(ads, features, correlationMetric = 'revenue', usedAdIds = new Set()) {
  const results = [];
  const processedTriples = new Set();
  const metricField = getMetricField(correlationMetric);
  
  for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
      for (let k = j + 1; k < features.length; k++) {
        const tripleKey = `${features[i]}-${features[j]}-${features[k]}`;
        if (processedTriples.has(tripleKey)) continue;
        processedTriples.add(tripleKey);
        
        const combinations = {};
        
        ads.forEach(ad => {
          const value1 = ad[features[i]];
          const value2 = ad[features[j]];
          const value3 = ad[features[k]];
          
          if (value1 && value2 && value3 &&
              value1 !== 'Not Applicable' && value1 !== 'N/A' &&
              value2 !== 'Not Applicable' && value2 !== 'N/A' &&
              value3 !== 'Not Applicable' && value3 !== 'N/A') {
            
            const key = `${value1} + ${value2} + ${value3}`;
            if (!combinations[key]) {
              combinations[key] = {
                count: 0,
                totalMetric: 0,
                totalSpend: 0,
                totalRevenue: 0,
                totalClicks: 0,
                totalImpressions: 0,
                totalPurchases: 0,
                metrics: [],
                exampleAds: [] // Store multiple ads for diverse selection
              };
            }
            combinations[key].count++;
            combinations[key].totalMetric += parseFloat(ad[metricField]);
            combinations[key].totalSpend += parseFloat(ad.total_spend || 0);
            combinations[key].totalRevenue += parseFloat(ad.total_revenue || 0);
            combinations[key].totalClicks += parseFloat(ad.total_clicks || 0);
            combinations[key].totalImpressions += parseFloat(ad.total_impressions || 0);
            combinations[key].totalPurchases += parseFloat(ad.total_purchases || 0);
            combinations[key].metrics.push(parseFloat(ad[metricField]));
            combinations[key].exampleAds.push(ad);
          }
        });
        
        // Process each combination only once with proper priority
        const seenCombinations = new Set();
        Object.entries(combinations).forEach(([combination, data]) => {
          // Skip if we've already processed this exact combination
          if (seenCombinations.has(combination)) {
            console.log('⚠️ Skipping duplicate combination in triples:', combination);
            return;
          }
          seenCombinations.add(combination);
          
          // Calculate aggregated metrics (weighted by spend/impressions)
          let avgMetric;
          if (correlationMetric === 'roas') {
            // ROAS: sum(revenue) / sum(spend)
            avgMetric = data.totalSpend > 0 ? data.totalRevenue / data.totalSpend : 0;
          } else if (correlationMetric === 'revenue') {
            // Revenue: average revenue per ad
            avgMetric = data.totalRevenue / data.count;
          } else if (correlationMetric === 'ctr') {
            // CTR: average of individual ad CTRs to match what's shown in ad details
            // Using simple average instead of aggregated to match user expectations
            avgMetric = data.metrics.length > 0 
              ? data.metrics.reduce((sum, ctr) => sum + ctr, 0) / data.metrics.length 
              : 0;
          } else if (correlationMetric === 'cpa') {
            // CPA: sum(spend) / sum(purchases)
            avgMetric = data.totalPurchases > 0 ? data.totalSpend / data.totalPurchases : 0;
          } else if (correlationMetric === 'spend') {
            // Spend: average spend per ad
            avgMetric = data.totalSpend / data.count;
          } else {
            // Fallback to simple average for other metrics
            avgMetric = data.totalMetric / data.count;
          }
          
          const exampleAd = selectDiverseExample(data.exampleAds, usedAdIds, correlationMetric);
          
          // Check if the combination has different values (more diverse)
          const [value1, value2, value3] = combination.split(' + ');
          const hasDifferentValues = value1 !== value2 && value2 !== value3 && value1 !== value3;
          
          // Determine priority based on count and value diversity
          let priority;
          if (data.count >= 2) {
            priority = hasDifferentValues ? 'high' : 'medium';
          } else {
            priority = 'low';
          }
          
          console.log('✅ Adding unique triple combination:', {
            combination,
            count: data.count,
            avgMetric: Math.round(avgMetric * 100) / 100,
            priority,
            hasDifferentValues
          });
          
          results.push({
            feature1: features[i],
            feature2: features[j],
            feature3: features[k],
            combination,
            count: data.count,
            avgMetric: Math.round(avgMetric * 100) / 100,
            totalMetric: Math.round(data.totalMetric * 100) / 100,
            totalSpend: Math.round(data.totalSpend * 100) / 100,
            totalRevenue: Math.round(data.totalRevenue * 100) / 100,
            exampleAd: exampleAd,
            exampleAds: data.exampleAds.slice(0, 3), // Return up to 3 examples for display
            all_ad_ids: data.exampleAds.map(ad => ad.raw_ad_id || ad.ad_id).filter(Boolean), // All ad IDs for time series chart
            priority: priority,
            hasDifferentValues: hasDifferentValues
          });
        });
      }
    }
  }
  
  // Sort by priority first (high > medium > low), then by metric
  const sortedResults = results.sort((a, b) => {
    // First sort by priority (high > medium > low)
    const priorityOrder = { 'high': 3, 'medium': 2, 'low': 1 };
    if (a.priority !== b.priority) {
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    }
    // Then sort by metric (for CPA, lower is better)
    return correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric;
  });
  
  console.log('🔍 Triple analysis before deduplication:', {
    totalCombinations: sortedResults.length,
    highPriorityCount: sortedResults.filter(r => r.priority === 'high').length,
    mediumPriorityCount: sortedResults.filter(r => r.priority === 'medium').length,
    lowPriorityCount: sortedResults.filter(r => r.priority === 'low').length,
    uniqueAdIds: [...new Set(sortedResults.flatMap(r => r.exampleAds?.map(ad => ad.raw_ad_id) || []))].length,
    sampleResults: sortedResults.slice(0, 5).map(r => ({
      combination: r.combination,
      avgMetric: r.avgMetric,
      count: r.count,
      priority: r.priority,
      hasDifferentValues: r.hasDifferentValues,
      adIds: r.exampleAds?.map(ad => ad.raw_ad_id) || []
    }))
  });
  
  const deduplicatedResults = deduplicateResults(sortedResults, correlationMetric);
  
  console.log('🔍 Triple analysis after deduplication:', {
    afterDeduplication: deduplicatedResults.length,
    sampleResults: deduplicatedResults.slice(0, 5).map(r => ({
      combination: r.combination,
      avgMetric: r.avgMetric,
      count: r.count,
      priority: r.priority,
      hasDifferentValues: r.hasDifferentValues
    }))
  });
  
  // Ensure diversity by limiting results from each priority level
  const highPriorityResults = deduplicatedResults.filter(r => r.priority === 'high').slice(0, 3);
  const mediumPriorityResults = deduplicatedResults.filter(r => r.priority === 'medium').slice(0, 2);
  const lowPriorityResults = deduplicatedResults.filter(r => r.priority === 'low').slice(0, 2);
  
  // Combine and sort by metric (for CPA, lower is better)
  const diverseResults = [...highPriorityResults, ...mediumPriorityResults, ...lowPriorityResults]
    .sort((a, b) => correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric);
  
  // Final check: ensure no duplicates in final results
  const finalUniqueResults = [];
  const finalSeenCombinations = new Set();
  
  for (const result of diverseResults) {
    if (!finalSeenCombinations.has(result.combination)) {
      finalSeenCombinations.add(result.combination);
      finalUniqueResults.push(result);
    } else {
      console.log('⚠️ Final deduplication: removing duplicate combination:', result.combination);
    }
  }
  
  // Split into top and bottom with unique metric values (for CPA, lower is better)
  const sortedUnique = finalUniqueResults.sort((a, b) => 
    correlationMetric === 'cpa' ? a.avgMetric - b.avgMetric : b.avgMetric - a.avgMetric
  );
  
  console.log('🔍 Triples - Total results available:', sortedUnique.length);
  
  // Get TOP 10 with highest metrics (unique combinations only)
  const top10 = [];
  const seenTopCombinations = new Set();
  console.log('🔍 Triples - Getting TOP 10 highest performing combinations');
  
  for (const result of sortedUnique) {
    if (top10.length >= 10) break;
    
    // Skip if we've already seen this exact combination
    if (seenTopCombinations.has(result.combination)) {
      console.log('⚠️ Triples - Skipping duplicate combination:', result.combination);
      continue;
    }
    
    seenTopCombinations.add(result.combination);
    top10.push(result);
    console.log(`✅ Triples - Added to top 10 (${top10.length}):`, result.combination, 'with metric:', result.avgMetric);
  }
  
  console.log('🔍 ALL SORTED UNIQUE RESULTS FOR TRIPLES (top to bottom):');
  sortedUnique.forEach((result, index) => {
    console.log(`${index + 1}. ${result.combination} - AVG: ${result.avgMetric}, COUNT: ${result.count}`);
  });
  
  console.log('🔍 Triple analysis final results:', {
    totalDiverseResults: diverseResults.length,
    finalUniqueResults: finalUniqueResults.length,
    highPriorityCount: highPriorityResults.length,
    mediumPriorityCount: mediumPriorityResults.length,
    lowPriorityCount: lowPriorityResults.length,
    top10Count: top10.length,
    top10Metrics: top10.map(r => ({ combination: r.combination, avgMetric: r.avgMetric, priority: r.priority, hasDifferentValues: r.hasDifferentValues }))
  });
  
  return top10;
}

function generateInsights(singleFeatures, pairAnalysis, tripleAnalysis, correlationMetric = 'revenue') {
  const insights = [];
  
  // Top performing single features
  const topSingle = singleFeatures.slice(0, 5);
  const bottomSingle = singleFeatures.slice(-5);
  
  insights.push({
    type: 'single_features',
    title: 'Top Performing Single Features',
    description: `Individual features with highest average ${correlationMetric.toUpperCase()}`,
    data: topSingle
  });
  
  insights.push({
    type: 'single_features',
    title: 'Lowest Performing Single Features',
    description: `Individual features with lowest average ${correlationMetric.toUpperCase()}`,
    data: bottomSingle
  });
  
  // Top performing combinations
  if (pairAnalysis.length > 0) {
    insights.push({
      type: 'feature_combinations',
      title: 'Top Feature Combinations (Pairs)',
      description: `Two-feature combinations with highest average ${correlationMetric.toUpperCase()}`,
      data: pairAnalysis.slice(0, 10)
    });
  }
  
  if (tripleAnalysis.length > 0) {
    insights.push({
      type: 'feature_combinations',
      title: 'Top Feature Combinations (Triples)',
      description: `Three-feature combinations with highest average ${correlationMetric.toUpperCase()}`,
      data: tripleAnalysis.slice(0, 10)
    });
  }
  
  return insights;
}

module.exports = router;

/**
 * Get the correct field name for ordering based on correlation metric
 */
function getOrderByField(metric) {
  switch (metric) {
    case 'revenue':
      return 'total_revenue';
    case 'roas':
      return 'roas';
    case 'ctr':
      return 'ctr';
    case 'spend':
      return 'total_spend';
    case 'cpa':
      return 'cpa';
    default:
      return 'total_revenue';
  }
}

/**
 * Get the correct field name for metric calculation
 */
function getMetricField(metric) {
  switch (metric) {
    case 'revenue':
      return 'total_revenue';
    case 'roas':
      return 'roas';
    case 'ctr':
      return 'ctr';
    case 'spend':
      return 'total_spend';
    case 'cpa':
      return 'cpa';
    default:
      return 'total_revenue';
  }
}

/**
 * Calculate average metric value
 */
function calculateAverageMetric(ads, metric) {
  const field = getMetricField(metric);
  return ads.reduce((sum, ad) => sum + parseFloat(ad[field]), 0) / ads.length;
}

/**
 * Select diverse example ads to avoid showing the same top performers repeatedly
 */
function selectDiverseExample(exampleAds, usedAdIds = new Set(), correlationMetric = 'revenue') {
  if (!exampleAds || exampleAds.length === 0) return null;
  
  const metricField = getMetricField(correlationMetric);
  
  // Sort ads by performance (descending)
  const sortedAds = [...exampleAds].sort((a, b) => parseFloat(b[metricField]) - parseFloat(a[metricField]));
  
  // Get ads that haven't been used yet
  const unusedAds = sortedAds.filter(ad => !usedAdIds.has(ad.raw_ad_id));
  
  if (unusedAds.length > 0) {
    // If we have unused ads, pick the one with the highest performance to show best examples
    const selectedAd = unusedAds[0]; // Pick the highest performing unused ad
    usedAdIds.add(selectedAd.raw_ad_id);
    return selectedAd;
  }
  
  // If all ads have been used, but we still need to show results,
  // pick the highest performing ad from this combination
  // This ensures we don't have empty results while still preferring diversity
  const selectedAd = sortedAds[0];
  console.log('⚠️ Using already-used ad for combination (to avoid empty results):', selectedAd.raw_ad_id);
  return selectedAd;
}

/**
 * Deduplicate results based on metrics to ensure diversity
 */
function deduplicateResults(results, correlationMetric = 'revenue') {
  const seenCombinations = new Set();
  const seenMetrics = new Set();
  const deduplicatedResults = [];
  
  console.log('🔍 Deduplication starting with', results.length, 'results');
  
  for (const result of results) {
    // Create a combination key that includes both the feature combination and metrics
    let combinationKey;
    if (result.feature && result.value) {
      // Single feature
      combinationKey = `${result.feature}:${result.value}`;
    } else if (result.feature1 && result.feature2 && result.combination) {
      // Feature pair or triple
      combinationKey = result.combination;
    } else {
      // Fallback to metric-based deduplication
      combinationKey = correlationMetric === 'roas' || correlationMetric === 'ctr' 
        ? `${result.avgMetric}` 
        : `${result.avgMetric}_${result.totalMetric}`;
    }
    
    // Create a metric signature to avoid identical performance
    const metricSignature = `${result.avgMetric}_${result.count}`;
    
    console.log('🔍 Deduplication check:', {
      combination: result.combination,
      combinationKey,
      metricSignature,
      avgMetric: result.avgMetric,
      count: result.count,
      combinationSeen: seenCombinations.has(combinationKey),
      metricSeen: seenMetrics.has(metricSignature)
    });
    
    // Skip if we've seen this exact combination OR this exact metric signature
    if (!seenCombinations.has(combinationKey) && !seenMetrics.has(metricSignature)) {
      seenCombinations.add(combinationKey);
      seenMetrics.add(metricSignature);
      deduplicatedResults.push(result);
    } else {
      console.log('⚠️ Skipping duplicate:', {
        combination: combinationKey,
        metricSignature: metricSignature,
        avgMetric: result.avgMetric,
        count: result.count
      });
    }
  }
  
  console.log('🔍 Deduplication complete:', {
    originalCount: results.length,
    deduplicatedCount: deduplicatedResults.length,
    removedCount: results.length - deduplicatedResults.length,
    uniqueCombinations: seenCombinations.size,
    uniqueMetrics: seenMetrics.size
  });
  
  return deduplicatedResults;
}
