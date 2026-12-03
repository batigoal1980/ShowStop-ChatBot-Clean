const express = require('express');
const router = express.Router();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

/**
 * Get trend analytics based on Asset Analysis AI labels
 * Analyzes patterns in visual, text, audio, and outlier categories
 */
router.post('/trends', async (req, res) => {
  try {
    const { 
      accountId, 
      category = 'hook', // hook, messaging, concept
      startDate, 
      endDate,
      minSpend = 0,
      minROAS = 0,
      minAds = 1
    } = req.body;

    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Ensure minSpend and minROAS are numbers
    const minSpendNum = parseFloat(minSpend) || 0;
    const minROASNum = parseFloat(minROAS) || 0;

    // Build date filter
    let dateFilter = '';
    if (startDate && endDate) {
      dateFilter = `AND adp.date >= '${startDate}' AND adp.date <= '${endDate}'`;
    } else {
      // Default to last 30 days
      dateFilter = `AND adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'`;
    }

    // Select the appropriate field based on category (now using derived patterns)
    let analysisField = '';
    switch (category) {
      case 'hook':
        analysisField = 'fbaa.hook_pattern';
        break;
      case 'messaging':
        analysisField = 'fbaa.messaging_pattern';
        break;
      case 'concept':
        analysisField = 'fbaa.concept_pattern';
        break;
      default:
        analysisField = 'fbaa.hook_pattern';
    }

    // Query to get all ads with Asset Analysis derived patterns and performance metrics
    const query = `
      WITH ad_performance AS (
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          a.asset_id,
          COALESCE(c.name, 'Unknown Campaign') as campaign_name,
          ${analysisField} as pattern_value,
          fbaa.hook_pattern,
          fbaa.messaging_pattern,
          fbaa.concept_pattern,
          fbaa.visual_description,
          fbaa.text_overlay_description,
          fbaa.audio_description,
          fbaa.most_distinct_thing,
          fbaa.asset_url,
          fbaa.media_format,
          SUM(adp.spend) as total_spend,
          SUM(adp.impressions) as total_impressions,
          SUM(adp.clicks) as total_clicks,
          SUM(adp.purchases) as total_purchases,
          SUM(adp.purchase_value) as total_revenue,
          CASE 
            WHEN SUM(adp.spend) > 0 THEN SUM(adp.purchase_value)::float / SUM(adp.spend)
            ELSE 0 
          END as roas,
          CASE 
            WHEN SUM(adp.impressions) > 0 THEN (SUM(adp.clicks)::float / SUM(adp.impressions) * 100)
            ELSE 0 
          END as ctr,
          CASE 
            WHEN SUM(adp.clicks) > 0 THEN (SUM(adp.purchases)::float / SUM(adp.clicks) * 100)
            ELSE 0 
          END as cvr
        FROM t_ad a
        JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
        LEFT JOIN t_ad_campaign c ON a.raw_campaign_id = c.raw_campaign_id
        LEFT JOIN t_asset_analysis fbaa ON fbaa.asset_id = a.asset_id AND fbaa.account_id = $1
        WHERE adp.raw_account_id = $1
          ${dateFilter}
          AND ${analysisField} IS NOT NULL
          AND ${analysisField} != ''
          AND ${analysisField} != 'Unknown'
          AND ${analysisField} != 'Other'
        GROUP BY 
          a.raw_ad_id, 
          a.name, 
          a.asset_id, 
          c.name,
          ${analysisField},
          fbaa.hook_pattern,
          fbaa.messaging_pattern,
          fbaa.concept_pattern,
          fbaa.visual_description,
          fbaa.text_overlay_description,
          fbaa.audio_description,
          fbaa.most_distinct_thing,
          fbaa.asset_url,
          fbaa.media_format
        HAVING SUM(adp.spend) >= CAST($2 AS NUMERIC)
      )
      SELECT 
        raw_ad_id,
        ad_name,
        asset_id,
        campaign_name,
        pattern_value,
        hook_pattern,
        messaging_pattern,
        concept_pattern,
        visual_description,
        text_overlay_description,
        audio_description,
        most_distinct_thing,
        asset_url,
        media_format,
        total_spend,
        total_impressions,
        total_clicks,
        total_purchases,
        total_revenue,
        roas,
        ctr,
        cvr
      FROM ad_performance
      WHERE CAST(total_spend AS NUMERIC) >= CAST($2 AS NUMERIC)
        AND ($3 = 0 OR CAST(roas AS NUMERIC) >= CAST($3 AS NUMERIC))
      ORDER BY total_revenue DESC
    `;

    const result = await pool.query(query, [accountId, minSpendNum, minROASNum]);
    const ads = result.rows;

    // Debug: Log filter application
    console.log(`🔍 Filter Debug:`);
    console.log(`   Min Spend: $${minSpendNum} (original: ${minSpend}, type: ${typeof minSpend})`);
    console.log(`   Min ROAS: ${minROASNum} (original: ${minROAS}, type: ${typeof minROAS})`);
    console.log(`   Ads returned from SQL: ${ads.length}`);
    if (ads.length > 0) {
      const minAdSpend = Math.min(...ads.map(ad => parseFloat(ad.total_spend || 0)));
      const maxAdSpend = Math.max(...ads.map(ad => parseFloat(ad.total_spend || 0)));
      console.log(`   Ad spend range: $${minAdSpend.toFixed(2)} - $${maxAdSpend.toFixed(2)}`);
      
      // Check for ads below threshold
      const belowThreshold = ads.filter(ad => parseFloat(ad.total_spend || 0) < minSpendNum);
      if (belowThreshold.length > 0) {
        console.log(`   ⚠️  WARNING: ${belowThreshold.length} ads below minSpend threshold!`);
        console.log(`   Sample: ${belowThreshold[0].ad_name} - $${parseFloat(belowThreshold[0].total_spend || 0).toFixed(2)}`);
      }
    }

    // Get taxonomy to fetch pattern descriptions
    const taxonomyQuery = `
      SELECT hook_patterns, messaging_patterns, concept_patterns
      FROM t_pattern_taxonomy
      WHERE account_id = $1
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const taxonomyResult = await pool.query(taxonomyQuery, [accountId]);
    let taxonomy = null;
    if (taxonomyResult.rows.length > 0) {
      const row = taxonomyResult.rows[0];
      // Handle JSONB - might be array or string
      let hook_patterns = row.hook_patterns;
      let messaging_patterns = row.messaging_patterns;
      let concept_patterns = row.concept_patterns;
      
      if (typeof hook_patterns === 'string') {
        hook_patterns = JSON.parse(hook_patterns);
        messaging_patterns = JSON.parse(messaging_patterns);
        concept_patterns = JSON.parse(concept_patterns);
      }
      
      taxonomy = { hook_patterns, messaging_patterns, concept_patterns };
    }

    // Group ads by pattern value (since we're using derived patterns, we can group directly)
    const trendGroups = groupAdsByDerivedPatterns(ads, category, taxonomy);

    // Debug: Log pattern grouping
    console.log(`🔍 Pattern Grouping Debug:`);
    console.log(`   Patterns created: ${trendGroups.length}`);
    trendGroups.forEach(trend => {
      const minAdSpend = Math.min(...trend.matchingAds.map(ad => parseFloat(ad.total_spend || 0)));
      if (trend.metrics.totalSpend < minSpendNum) {
        console.log(`   ⚠️  Pattern "${trend.name}": Total spend $${trend.metrics.totalSpend.toFixed(2)} < $${minSpendNum}`);
        console.log(`      Ads: ${trend.matchingAds.length}, Min ad spend: $${minAdSpend.toFixed(2)}`);
        console.log(`      Individual ad spends: ${trend.matchingAds.map(ad => `$${parseFloat(ad.total_spend || 0).toFixed(2)}`).join(', ')}`);
      }
    });

    // Filter trends by minimum ads, minSpend, and minROAS at cluster level
    const filteredTrends = trendGroups.filter(trend => {
      const meetsMinAds = trend.metrics.totalAds >= minAds;
      const meetsMinSpend = trend.metrics.totalSpend >= minSpendNum;
      const meetsMinROAS = minROASNum === 0 || trend.metrics.roas >= minROASNum;
      
      if (!meetsMinSpend) {
        console.log(`   ❌ Filtered out pattern "${trend.name}": Total spend $${trend.metrics.totalSpend.toFixed(2)} < $${minSpendNum}`);
      }
      if (!meetsMinROAS && minROASNum > 0) {
        console.log(`   ❌ Filtered out pattern "${trend.name}": ROAS ${trend.metrics.roas.toFixed(2)}x < ${minROASNum}x`);
      }
      
      return meetsMinAds && meetsMinSpend && meetsMinROAS;
    });

    res.json({
      success: true,
      data: {
        trends: filteredTrends,
        totalAds: ads.length,
        category
      }
    });

  } catch (error) {
    console.error('Trend analytics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch trend analytics',
      message: error.message
    });
  }
});

/**
 * Group ads by derived patterns (hook, messaging, concept)
 * Since we're using pre-computed patterns, we can group directly by pattern value
 */
function groupAdsByDerivedPatterns(ads, category, taxonomy = null) {
  const patternGroups = new Map();

  // Group ads by their pattern value
  ads.forEach(ad => {
    const patternValue = ad.pattern_value || 'Unknown';
    if (patternValue === 'Unknown') return;

    if (!patternGroups.has(patternValue)) {
      patternGroups.set(patternValue, []);
    }
    patternGroups.get(patternValue).push(ad);
  });

  // Helper to get pattern description from taxonomy
  const getPatternDescription = (patternValue, category) => {
    if (!taxonomy) return getCategoryDescription(category, patternValue);
    
    let patterns;
    switch (category) {
      case 'hook':
        patterns = taxonomy.hook_patterns;
        break;
      case 'messaging':
        patterns = taxonomy.messaging_patterns;
        break;
      case 'concept':
        patterns = taxonomy.concept_patterns;
        break;
      default:
        return getCategoryDescription(category, patternValue);
    }
    
    if (!patterns || !Array.isArray(patterns)) {
      return getCategoryDescription(category, patternValue);
    }
    
    // Find matching pattern
    const found = patterns.find(p => {
      const name = typeof p === 'string' ? p : p.name;
      return name === patternValue || name.toLowerCase() === patternValue.toLowerCase();
    });
    
    if (found) {
      if (typeof found === 'string') {
        return getCategoryDescription(category, patternValue);
      }
      return found.description || getCategoryDescription(category, patternValue);
    }
    
    return getCategoryDescription(category, patternValue);
  };

  const trendGroups = [];

  patternGroups.forEach((matchingAds, patternValue) => {
    if (matchingAds.length === 0) return;

    // Calculate aggregated metrics
    const totalSpend = matchingAds.reduce((sum, ad) => sum + parseFloat(ad.total_spend || 0), 0);
    const totalRevenue = matchingAds.reduce((sum, ad) => sum + parseFloat(ad.total_revenue || 0), 0);
    const totalImpressions = matchingAds.reduce((sum, ad) => sum + parseFloat(ad.total_impressions || 0), 0);
    const totalClicks = matchingAds.reduce((sum, ad) => sum + parseFloat(ad.total_clicks || 0), 0);
    const totalPurchases = matchingAds.reduce((sum, ad) => sum + parseFloat(ad.total_purchases || 0), 0);

    const roas = totalSpend > 0 ? totalRevenue / totalSpend : 0;
    const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const cvr = totalClicks > 0 ? (totalPurchases / totalClicks) * 100 : 0;

    // Get sample ads (top 3 by revenue)
    const sampleAds = matchingAds
      .sort((a, b) => parseFloat(b.total_revenue || 0) - parseFloat(a.total_revenue || 0))
      .slice(0, 3)
      .map(ad => ({
        ad_name: ad.ad_name,
        asset_url: ad.asset_url,
        media_format: ad.media_format,
        roas: parseFloat(ad.roas || 0),
        total_revenue: parseFloat(ad.total_revenue || 0)
      }));

    trendGroups.push({
      id: `trend-${category}-${patternValue.replace(/\s+/g, '-').toLowerCase()}`,
      name: patternValue,
      description: getPatternDescription(patternValue, category),
      pattern: patternValue,
      category,
      icon: getCategoryIcon(category),
      color: getCategoryColor(category),
      matchingAds: matchingAds.map(ad => ({
        ad_name: ad.ad_name,
        campaign_name: ad.campaign_name,
        asset_url: ad.asset_url,
        media_format: ad.media_format,
        hook_pattern: ad.hook_pattern,
        messaging_pattern: ad.messaging_pattern,
        concept_pattern: ad.concept_pattern,
        visual_description: ad.visual_description,
        text_overlay_description: ad.text_overlay_description,
        audio_description: ad.audio_description,
        most_distinct_thing: ad.most_distinct_thing,
        roas: parseFloat(ad.roas || 0),
        total_spend: parseFloat(ad.total_spend || 0),
        total_revenue: parseFloat(ad.total_revenue || 0),
        ctr: parseFloat(ad.ctr || 0)
      })),
      metrics: {
        totalAds: matchingAds.length,
        avgSpend: totalSpend / matchingAds.length,
        avgRevenue: totalRevenue / matchingAds.length,
        roas: parseFloat(roas.toFixed(2)),
        ctr: parseFloat(ctr.toFixed(2)),
        cvr: parseFloat(cvr.toFixed(2)),
        totalSpend,
        totalRevenue,
        totalImpressions,
        totalClicks,
        totalPurchases
      },
      sampleAds
    });
  });

  // Sort by ROAS descending
  return trendGroups.sort((a, b) => b.metrics.roas - a.metrics.roas);
}

function getCategoryDescription(category, patternValue) {
  const descriptions = {
    hook: `Ads using "${patternValue}" hook strategy to capture attention`,
    messaging: `Ads following "${patternValue}" messaging approach`,
    concept: `Ads featuring "${patternValue}" creative concept`
  };
  return descriptions[category] || `Ads with "${patternValue}" pattern`;
}

function getCategoryIcon(category) {
  const icons = {
    hook: '🎣',
    messaging: '💬',
    concept: '📝'
  };
  return icons[category] || '📊';
}

function getCategoryColor(category) {
  const colors = {
    hook: 'from-cyan-500 to-blue-600',
    messaging: 'from-purple-500 to-pink-600',
    concept: 'from-emerald-500 to-teal-600'
  };
  return colors[category] || 'from-gray-500 to-gray-600';
}

/**
 * Generate actionable, tailor-made ad concepts based on a trend
 */
router.post('/generate-variations', async (req, res) => {
  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });

    const {
      accountId,
      trendName,
      trendDescription,
      patternCategory,
      patternValue,
      sampleAds,
      metrics
    } = req.body;

    if (!accountId || !trendName) {
      return res.status(400).json({ success: false, error: 'Account ID and trend name required' });
    }

    // Build prompt for generating actionable concepts
    const prompt = `You are an expert ad creative strategist. Generate 5 actionable, tailor-made ad concepts based on the following high-performing trend.

TREND ANALYSIS:
- Trend Name: ${trendName}
- Description: ${trendDescription}
- Pattern Category: ${patternCategory}
- Pattern Value: ${patternValue}
- Performance: ROAS ${metrics.roas}x, ${metrics.totalAds} ads, $${(metrics.totalSpend / 1000).toFixed(1)}K spend

SAMPLE HIGH-PERFORMING ADS IN THIS TREND:
${sampleAds.map((ad, i) => `
Ad ${i + 1}: ${ad.ad_name}
- Hook: ${ad.hook_pattern || 'N/A'}
- Messaging: ${ad.messaging_pattern || 'N/A'}
- Concept: ${ad.concept_pattern || 'N/A'}
- Visual: ${ad.visual_description || 'N/A'}
- Text Overlay: ${ad.text_overlay_description || 'N/A'}
- Audio: ${ad.audio_description || 'N/A'}
`).join('\n')}

TASK: Create 5 NEW, ACTIONABLE ad concepts that:
1. Follow the "${patternValue}" pattern but with fresh variations
2. Are SPECIFIC and ACTIONABLE (not generic templates)
3. Include concrete details: exact hook text, specific visual elements, precise messaging, production notes
4. Are tailor-made for this specific product/brand based on the sample ads
5. Each concept should be distinct and testable

For each concept, provide:
- HOOK: Exact opening text/visual/audio (first 3 seconds) - be specific
- MESSAGING: Core message framework with key phrases and emotional triggers
- VISUAL: Detailed visual direction (shots, lighting, pacing, key scenes)
- CTA: Specific call-to-action text

Return your response as a JSON object with this EXACT structure:
{
  "concepts": [
    {
      "id": 1,
      "title": "Concept Name - Brief Description",
      "hook": "Specific, actionable hook description with exact text/visual/audio elements",
      "messaging": "Detailed messaging framework with key phrases, emotional triggers, and proof points",
      "visual": "Detailed visual direction including shots, lighting, pacing, and key scenes",
      "cta": "Specific call-to-action text"
    },
    ...
  ]
}

Return ONLY the JSON object - no markdown, no explanation, no additional text.`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    // Parse JSON response
    let concepts;
    try {
      const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      concepts = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error('Failed to parse concepts JSON:', text.substring(0, 200));
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        concepts = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No valid JSON found in response');
      }
    }

    res.json({
      success: true,
      data: {
        concepts: concepts.concepts || []
      }
    });

  } catch (error) {
    console.error('Error generating concepts:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate concepts',
      message: error.message
    });
  }
});

/**
 * Check if trend analytics data exists for an account
 * Returns true if there are any patterns (hook, messaging, or concept) for the account
 */
router.get('/check-data/:accountId', async (req, res) => {
  try {
    const { accountId } = req.params;

    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Simple check: see if there are any assets with patterns
    const query = `
      SELECT COUNT(*) as count
      FROM t_asset_analysis
      WHERE account_id = $1
        AND (
          hook_pattern IS NOT NULL 
          OR messaging_pattern IS NOT NULL 
          OR concept_pattern IS NOT NULL
        )
      LIMIT 1
    `;

    const result = await pool.query(query, [accountId]);
    const hasData = result.rows[0]?.count > 0;

    res.json({
      success: true,
      hasData: hasData,
      count: parseInt(result.rows[0]?.count || 0)
    });

  } catch (error) {
    console.error('Error checking trend analytics data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to check trend analytics data',
      message: error.message
    });
  }
});

module.exports = router;

