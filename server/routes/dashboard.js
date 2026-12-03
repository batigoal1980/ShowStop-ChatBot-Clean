const express = require('express');
const router = express.Router();
const { Pool } = require('pg');

// Helper function to build ad name filter clause with include/exclude support
const buildAdNameFilterClause = (adNameFilter) => {
  if (!adNameFilter || !adNameFilter.keywords || adNameFilter.keywords.length === 0) {
    return '';
  }
  
  const validKeywords = adNameFilter.keywords.filter(keyword => keyword && keyword.trim());
  if (validKeywords.length === 0) return '';
  
  const keywordConditions = validKeywords.map(keyword => 
    `a.name ILIKE '%${keyword.trim()}%'`
  );
  
  const joinOperator = (adNameFilter.logic === 'OR') ? ' OR ' : ' AND ';
  const combinedCondition = keywordConditions.join(joinOperator);
  
  // Apply include/exclude mode
  if (adNameFilter.mode === 'exclude') {
    return `AND NOT (${combinedCondition})`;
  } else {
    return `AND (${combinedCondition})`;
  }
};

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Get current period metrics (replaces AI query for topline metrics)
router.post('/metrics', async (req, res) => {
  try {
    const { accountId, currentStart, currentEnd, adNameFilter } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter
    const dateFilter = currentEnd ? 
      `adp.date >= ${currentStart} AND adp.date <= ${currentEnd}` : 
      `adp.date >= ${currentStart}`;

    const metricsQuery = `
      SELECT 
        SUM(adp.impressions) as total_impressions,
        SUM(adp.spend) as total_spend,
        SUM(adp.clicks) as total_clicks,
        SUM(adp.purchases) as total_conversions,
        SUM(adp.purchase_value) as total_revenue,
        ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 2) as avg_ctr,
        ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.clicks), 0))::numeric, 2) as avg_cpc,
        ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as avg_roas,
        ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.purchases), 0))::numeric, 2) as avg_cpa,
        ROUND((SUM(adp.purchases)::float / NULLIF(SUM(adp.clicks), 0) * 100)::numeric, 2) as avg_cvr,
        COUNT(DISTINCT adp.raw_ad_id) as active_ads
      FROM t_ad_daily_performance adp
      JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
      WHERE adp.raw_account_id = $1 
        AND ${dateFilter}
        ${adNameFilterClause}
    `;

    const result = await pool.query(metricsQuery, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Metrics query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch metrics'
    });
  }
});

// Get previous period metrics for comparison
router.post('/previous-metrics', async (req, res) => {
  try {
    const { accountId, previousStart, previousEnd } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    const query = `
      SELECT 
        SUM(impressions) as total_impressions,
        SUM(spend) as total_spend,
        SUM(clicks) as total_clicks,
        SUM(purchases) as total_conversions,
        SUM(purchase_value) as total_revenue
      FROM t_ad_daily_performance 
      WHERE raw_account_id = $1 
        AND date >= ${previousStart} 
        AND date < ${previousEnd}
    `;

    const result = await pool.query(query, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Previous metrics query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch previous metrics'
    });
  }
});

// Get performance trends (replaces AI query for trends chart)
router.post('/trends', async (req, res) => {
  try {
    const { accountId, currentStart, currentEnd, trendGrouping, trendLimit, adNameFilter } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter
    const dateFilter = currentEnd ? 
      `adp.date >= ${currentStart} AND adp.date <= ${currentEnd}` : 
      `adp.date >= ${currentStart}`;

    const query = `
      SELECT 
        CASE 
          WHEN '${trendGrouping}' = 'day' THEN adp.date::date
          ELSE DATE_TRUNC('${trendGrouping}', adp.date)::date
        END as period, 
        SUM(adp.spend) as total_spend, 
        ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas 
      FROM t_ad_daily_performance adp
      JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
      WHERE adp.raw_account_id = $1 
        AND ${dateFilter}
        ${adNameFilterClause}
      GROUP BY 
        CASE 
          WHEN '${trendGrouping}' = 'day' THEN adp.date::date
          ELSE DATE_TRUNC('${trendGrouping}', adp.date)::date
        END 
      ORDER BY period DESC 
      LIMIT ${trendLimit}
    `;

    const result = await pool.query(query, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Trends query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch trends'
    });
  }
});

// Get top performing content (replaces AI query for top content)
router.post('/top-content', async (req, res) => {
  try {
    const { accountId, currentStart, currentEnd, adNameFilter } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter
    const dateFilter = currentEnd ? 
      `adp.date >= ${currentStart} AND adp.date <= ${currentEnd}` : 
      `adp.date >= ${currentStart}`;

    const query = `
      SELECT 
        a.name as ad_name,
        SUM(adp.impressions) as total_impressions,
        SUM(adp.clicks) as total_clicks,
        SUM(adp.spend) as total_spend,
        SUM(adp.purchase_value) as total_revenue,
        ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 2) as ctr,
        ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas
      FROM t_ad_daily_performance adp
      JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
      WHERE adp.raw_account_id = $1
        AND ${dateFilter}
        ${adNameFilterClause}
      GROUP BY a.raw_ad_id, a.name
      ORDER BY SUM(adp.impressions) DESC
      LIMIT 50
    `;

    const result = await pool.query(query, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Top content query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch top content'
    });
  }
});

// Get ad types breakdown (replaces AI query for ad types)
router.post('/ad-types', async (req, res) => {
  try {
    const { accountId, currentStart, currentEnd, adNameFilter } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter
    const dateFilter = currentEnd ? 
      `adp.date >= ${currentStart} AND adp.date <= ${currentEnd}` : 
      `adp.date >= ${currentStart}`;

    const query = `
      SELECT 
        COALESCE(il.f_ad_type, vl.video_ad_type, 'Unknown') as ad_type,
        COUNT(DISTINCT a.raw_ad_id) as count,
        SUM(adp.impressions) as total_impressions,
        SUM(adp.spend) as total_spend,
        SUM(adp.purchase_value) as total_revenue,
        ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 2) as ctr,
        ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas
      FROM t_ad_daily_performance adp
      JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = $1
      WHERE adp.raw_account_id = $1
        AND ${dateFilter}
        ${adNameFilterClause}
      GROUP BY COALESCE(il.f_ad_type, vl.video_ad_type, 'Unknown')
      ORDER BY SUM(adp.spend) DESC
      LIMIT 10
    `;

    const result = await pool.query(query, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Ad types query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch ad types'
    });
  }
});

// Get highest spending features (replaces AI query for features)
router.post('/features', async (req, res) => {
  try {
    const { accountId, currentStart, currentEnd, adNameFilter } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter
    const dateFilter = currentEnd ? 
      `adp.date >= ${currentStart} AND adp.date <= ${currentEnd}` : 
      `adp.date >= ${currentStart}`;

    const query = `
      SELECT 
        feature_name,
        feature_type,
        feature_value,
        COUNT(DISTINCT raw_ad_id) as number_of_ads,
        SUM(spend) as total_spend,
        SUM(impressions) as total_impressions,
        SUM(clicks) as total_clicks,
        ROUND((SUM(clicks)::float / NULLIF(SUM(impressions), 0) * 100)::numeric, 2) as ctr,
        ROUND((SUM(purchase_value)::float / NULLIF(SUM(spend), 0))::numeric, 2) as roas
      FROM (
        SELECT DISTINCT
          a.raw_ad_id,
          unnest(ARRAY[
            'Visual: Product Position', 'Visual: Setting', 'Visual: Lighting',
            'Audio: Voice Tone', 'Audio: Music Mood', 'Audio: Speaking Pace',
            'Text: Alignment', 'Text: Position', 'Text: Size'
          ]) as feature_name,
          'Creative Feature' as feature_type,
          unnest(ARRAY[
            COALESCE(il.f_product_position, vl.cf_product_position),
            COALESCE(il.f_setting, vl.cf_setting),
            COALESCE(il.f_lighting, vl.cf_lighting),
            vl.cf_voice_tone,
            vl.cf_music_mood,
            vl.cf_speaking_pace,
            COALESCE(il.f_text_alignment, vl.cf_text_alignment),
            COALESCE(il.f_text_position, vl.cf_text_position),
            COALESCE(il.f_text_size, vl.cf_text_size)
          ]) as feature_value,
          adp.spend,
          adp.impressions,
          adp.clicks,
          adp.purchase_value
        FROM t_ad_daily_performance adp
        JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
        LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
        LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = $1
        WHERE adp.raw_account_id = $1
          AND ${dateFilter}
          ${adNameFilterClause}
      ) features
      WHERE feature_value IS NOT NULL AND feature_value != ''
      GROUP BY feature_name, feature_type, feature_value
      HAVING SUM(impressions) >= 1000 AND COUNT(DISTINCT raw_ad_id) >= 2
      ORDER BY total_spend DESC
      LIMIT 10
    `;

    const result = await pool.query(query, [accountId]);
    
    res.json({
      success: true,
      data: result.rows
    });
    
  } catch (error) {
    console.error('Features query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch features'
    });
  }
});

// Get cross-account benchmarks for ad types (special endpoint for industry benchmarks)
router.post('/benchmarks/ad-types', async (req, res) => {
  try {
    const { adTypes, dateRange } = req.body;
    
    if (!adTypes || !Array.isArray(adTypes) || adTypes.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'adTypes array is required' 
      });
    }

    console.log(`🔍 Benchmark request for ${adTypes.length} ad types:`, adTypes.map(at => `${at.ad_type} (${at.media_type})`));

    // Parse date range or default to last 30 days (using PST timezone)
    let dateCondition = "adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'";
    if (dateRange) {
      // Extract date range from string like "CURRENT_DATE - INTERVAL '7 days'"
      const intervalMatch = dateRange.match(/INTERVAL '(\d+) days?'/i);
      if (intervalMatch) {
        const days = intervalMatch[1];
        dateCondition = `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${days} days'`;
      }
    }

    // Build WHERE conditions for specific ad types and media types
    const adTypeConditions = adTypes.map(item => 
      `(COALESCE(il.f_ad_type, vl.video_ad_type) = '${item.ad_type}' AND 
        CASE WHEN il.id IS NOT NULL THEN 'Image' WHEN vl.id IS NOT NULL THEN 'Video' ELSE 'Unknown' END = '${item.media_type}')`
    ).join(' OR ');

    const query = `
      SELECT 
        COALESCE(il.f_ad_type, vl.video_ad_type) as ad_type,
        CASE 
          WHEN il.id IS NOT NULL THEN 'Image' 
          WHEN vl.id IS NOT NULL THEN 'Video' 
          ELSE 'Unknown' 
        END as media_type,
        COUNT(DISTINCT adp.raw_account_id) as account_count,
        COUNT(DISTINCT a.raw_ad_id) as total_ads,
        ROUND(AVG((adp.clicks::float / NULLIF(adp.impressions, 0) * 100)::numeric), 2) as avg_ctr,
        ROUND(AVG((adp.purchases::float / NULLIF(adp.clicks, 0) * 100)::numeric), 2) as avg_cvr,
        ROUND(AVG((adp.purchase_value::float / NULLIF(adp.spend, 0))::numeric), 2) as avg_roas,
        ROUND(AVG((adp.spend::float / NULLIF(adp.impressions, 0) * 1000)::numeric), 2) as avg_cpm,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (adp.clicks::float / NULLIF(adp.impressions, 0) * 100))::numeric, 2) as median_ctr,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (adp.purchases::float / NULLIF(adp.clicks, 0) * 100))::numeric, 2) as median_cvr,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY (adp.purchase_value::float / NULLIF(adp.spend, 0)))::numeric, 2) as median_roas
      FROM t_ad a
      JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = adp.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = adp.raw_account_id
      WHERE ${dateCondition}
        AND (${adTypeConditions})
      GROUP BY 
        COALESCE(il.f_ad_type, vl.video_ad_type),
        CASE 
          WHEN il.id IS NOT NULL THEN 'Image' 
          WHEN vl.id IS NOT NULL THEN 'Video' 
          ELSE 'Unknown' 
        END
      HAVING SUM(adp.impressions) >= 100
      ORDER BY total_ads DESC
    `;

    console.log(`🔍 Executing cross-account benchmark query...`);
    const result = await pool.query(query);
    
    console.log(`✅ Benchmark query successful: ${result.rows.length} benchmarks found`);
    
    res.json({
      success: true,
      data: result.rows,
      query_info: {
        ad_types_requested: adTypes.length,
        benchmarks_found: result.rows.length,
        date_condition: dateCondition
      }
    });
    
  } catch (error) {
    console.error('Benchmark query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch benchmarks: ' + error.message,
      errorCode: error.code,
      errorDetails: error.detail
    });
  }
});

// Generic group-by analysis endpoint
router.post('/group-by', async (req, res) => {
  try {
    const { accountId, groupBy, dateRange, adNameFilter, correlationMetric = 'roas' } = req.body;
    
    if (!accountId || !groupBy) {
      return res.status(400).json({ success: false, error: 'Account ID and groupBy are required' });
    }

    // Build ad name filter if provided
    const adNameFilterClause = buildAdNameFilterClause(adNameFilter);

    // Build date filter - handle both string SQL conditions and date objects
    let dateCondition;
    if (typeof dateRange === 'string') {
      // SQL condition string (e.g., "adp.date >= CURRENT_DATE - INTERVAL '7 days'")
      dateCondition = dateRange;
    } else if (dateRange?.startDate && dateRange?.endDate) {
      // Custom date range
      dateCondition = `adp.date >= '${dateRange.startDate}' AND adp.date <= '${dateRange.endDate}'`;
    } else if (dateRange?.days) {
      // Preset days
      dateCondition = `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${dateRange.days} days'`;
    } else {
      dateCondition = `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '7 days'`;
    }

    // Map groupBy to SQL field
    const groupByFieldMap = {
      'asset-id': 'a.asset_id',
      'campaign-name': 'COALESCE(c.name, \'Unknown Campaign\')',
      // Note: concept and hook from Asset Analysis analysis may not be in the table yet
      // For now, we'll skip these or they can be added later when the table schema is updated
      'concept': 'NULL', // Placeholder - will need to add concept column to t_asset_analysis
      'hook': 'NULL', // Placeholder - hook analysis is handled separately via copy-theme-analysis
      'ad-type': 'COALESCE(il.f_ad_type, vl.video_ad_type, \'Unknown\')',
      'value-proposition': 'COALESCE(il.f_value_proposition, vl.video_value_proposition, \'Unknown\')',
      'content-category': 'COALESCE(il.f_content_category, vl.cf_content_category, \'Unknown\')',
      'talent-quantity': 'COALESCE(il.f_talent_quantity, vl.cf_talent_quantity, \'Unknown\')',
      'talent-gender': 'COALESCE(il.f_talent_gender, vl.cf_talent_gender, \'Unknown\')',
      'talent-age': 'COALESCE(il.f_talent_age_range, vl.cf_talent_age_range, \'Unknown\')',
      'setting': 'COALESCE(il.f_setting, vl.cf_setting, \'Unknown\')',
      'music-playing': 'CASE WHEN COALESCE(vl.cf_music_playing, 0) > 0 THEN \'Yes\' ELSE \'No\' END',
      'music-genre': 'COALESCE(vl.cf_music_genre, \'Unknown\')',
      'voiceover': 'CASE WHEN COALESCE(vl.cf_voiceover, 0) > 0 THEN \'Yes\' ELSE \'No\' END',
      'dominant-color': 'COALESCE(il.f_dominant_color, vl.cf_dominant_color, \'Unknown\')',
      'video-length': `CASE 
        WHEN vl.video_duration <= 14 THEN '0-14s'
        WHEN vl.video_duration > 14 AND vl.video_duration <= 29 THEN '15-29s'
        WHEN vl.video_duration > 29 AND vl.video_duration <= 59 THEN '30-59s'
        WHEN vl.video_duration > 59 AND vl.video_duration <= 90 THEN '1m-1.5m'
        WHEN vl.video_duration > 90 AND vl.video_duration <= 120 THEN '1.5m-2m'
        WHEN vl.video_duration > 120 AND vl.video_duration <= 300 THEN '2m-5m'
        WHEN vl.video_duration > 300 THEN '5m+'
        ELSE NULL
      END`
    };

    const groupByField = groupByFieldMap[groupBy];
    if (!groupByField) {
      return res.status(400).json({ success: false, error: `Invalid groupBy: ${groupBy}` });
    }

    // Determine which joins are needed
    const needsCampaign = groupBy === 'campaign-name';
    const needsAssetAnalysis = groupBy === 'concept' || groupBy === 'hook';
    // Always need image/video labelings for media_type determination in CASE statement
    // Only exclude if we're grouping by video-length (which already requires video labelings)
    const needsImageLabeling = groupBy === 'video-length' ? false : true; // Always needed for media_type
    const needsVideoLabeling = true; // Always needed for media_type or video-length

    // Build the query
    // For media_type, handle cases where il or vl might not be joined
    const mediaTypeCase = groupBy === 'video-length' 
      ? `CASE WHEN vl.id IS NOT NULL THEN 'Video' ELSE 'Unknown' END`
      : `CASE 
          WHEN il.id IS NOT NULL THEN 'Image' 
          WHEN vl.id IS NOT NULL THEN 'Video' 
          ELSE 'Unknown' 
        END`;
    
    let query = `
      SELECT 
        ${groupByField} as group_value,
        ${mediaTypeCase} as media_type,
        ARRAY_AGG(DISTINCT a.raw_ad_id) as ad_ids,
        COUNT(DISTINCT a.raw_ad_id) as number_of_ads,
        SUM(adp.impressions) as total_impressions,
        SUM(adp.clicks) as total_clicks,
        SUM(adp.spend) as total_spend,
        SUM(adp.purchases) as total_conversions,
        SUM(adp.purchase_value) as total_revenue,
        ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 4) as ctr,
        ROUND((SUM(adp.purchases)::float / NULLIF(SUM(adp.clicks), 0) * 100)::numeric, 4) as cvr,
        ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas,
        ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.impressions), 0) * 1000)::numeric, 2) as cpm,
        ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.purchases), 0))::numeric, 2) as cpa,
        COUNT(DISTINCT adp.date) as active_days
      FROM t_ad a
      JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
      ${needsCampaign ? 'LEFT JOIN t_ad_campaign c ON a.raw_campaign_id = c.raw_campaign_id' : ''}
      ${needsAssetAnalysis ? 'LEFT JOIN t_asset_analysis fbaa ON fbaa.asset_id = a.asset_id AND fbaa.account_id = $1' : ''}
      ${needsImageLabeling ? 'LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1' : ''}
      ${needsVideoLabeling ? 'LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = $1' : ''}
      WHERE adp.raw_account_id = $1
        AND ${dateCondition}
        ${adNameFilterClause}
        ${groupBy === 'video-length' ? 'AND vl.video_duration IS NOT NULL AND vl.video_duration > 0' : ''}
        ${groupBy === 'music-playing' || groupBy === 'voiceover' ? 'AND vl.id IS NOT NULL' : ''}
        ${groupBy === 'concept' || groupBy === 'hook' ? 'AND fbaa.id IS NOT NULL' : ''}
    `;

    // Add GROUP BY clause
    const groupByMediaType = groupBy === 'video-length'
      ? `CASE WHEN vl.id IS NOT NULL THEN 'Video' ELSE 'Unknown' END`
      : `CASE 
          WHEN il.id IS NOT NULL THEN 'Image' 
          WHEN vl.id IS NOT NULL THEN 'Video' 
          ELSE 'Unknown' 
        END`;
    
    query += `
      GROUP BY ${groupByField},
        ${groupByMediaType}
    `;

    // Add HAVING clause and ORDER BY
    // For setting, filter out NULL and empty strings but allow 'Unknown' (in case data doesn't exist yet)
    // Setting should work for both image (f_setting) and video (cf_setting)
    const nullCheck = groupBy === 'setting'
      ? `AND (${groupByField} IS NOT NULL AND ${groupByField} != '')`
      : `AND ${groupByField} IS NOT NULL`;
    
    query += `
      HAVING SUM(adp.impressions) >= 100
        ${nullCheck}
    `;

    // Order by correlation metric
    const orderByField = correlationMetric === 'revenue' ? 'total_revenue' :
                        correlationMetric === 'ctr' ? 'ctr' :
                        correlationMetric === 'spend' ? 'total_spend' :
                        correlationMetric === 'cpa' ? 'cpa' :
                        'roas';
    const orderDirection = correlationMetric === 'cpa' ? 'ASC' : 'DESC';
    
    query += ` ORDER BY ${orderByField} ${orderDirection}`;
    
    // Limit results for ad name, campaign name, and asset ID to top 20
    if (groupBy === 'top-performing' || groupBy === 'campaign-name' || groupBy === 'asset-id') {
      query += ` LIMIT 20`;
    }

    console.log(`🔍 Group By Query (${groupBy}):`, query.substring(0, 500));

    const result = await pool.query(query, [accountId]);
    
    // Transform data to match AdTypeAnalysis format
    const transformedData = result.rows.map(row => ({
      ad_type: row.group_value || 'Unknown', // Use ad_type field name for compatibility
      media_type: row.media_type,
      ad_ids: row.ad_ids || [],
      number_of_ads: parseInt(row.number_of_ads) || 0,
      total_impressions: parseInt(row.total_impressions) || 0,
      total_clicks: parseInt(row.total_clicks) || 0,
      total_spend: parseFloat(row.total_spend) || 0,
      total_conversions: parseInt(row.total_conversions) || 0,
      total_revenue: parseFloat(row.total_revenue) || 0,
      ctr: parseFloat(row.ctr) || 0,
      cvr: parseFloat(row.cvr) || 0,
      roas: parseFloat(row.roas) || 0,
      cpm: parseFloat(row.cpm) || 0,
      cpa: parseFloat(row.cpa) || 0,
      active_days: parseInt(row.active_days) || 0
    }));

    res.json({
      success: true,
      data: transformedData,
      groupBy: groupBy
    });
    
  } catch (error) {
    console.error('Group by query error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch group by analysis',
      details: error.message
    });
  }
});

module.exports = router; 