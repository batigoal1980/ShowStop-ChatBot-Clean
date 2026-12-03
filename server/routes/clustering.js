const express = require('express');
const { Pool } = require('pg');
const { Anthropic } = require('@anthropic-ai/sdk');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

// Helper function to clean ads array - extract only ad IDs if they contain names
function cleanAdsArray(ads) {
  if (!ads || !Array.isArray(ads)) return [];
  
  return ads.map(ad => {
    // If ad contains colon (like "120230809480270055:Broad - Dalaney PSL Original"), extract just the ID
    if (typeof ad === 'string' && ad.includes(':')) {
      return ad.split(':')[0].trim();
    }
    return ad;
  }).filter(ad => ad && ad.trim().length > 0); // Remove empty entries
}

const router = express.Router();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/**
 * Get ad data for copy clustering
 */
router.post('/copy-data', async (req, res) => {
  try {
    const { accountId, dateRange, adNameFilter } = req.body;

    let whereConditions = ['a.raw_account_id = $1'];
    let queryParams = [accountId];
    let paramIndex = 2;

    // Add date range condition
    if (dateRange && typeof dateRange === 'string') {
      // Check if dateRange is a complete SQL condition or just a date value
      if (dateRange.includes('adp.date') || dateRange.includes('CURRENT_DATE') || dateRange.includes('INTERVAL')) {
        // It's a complete SQL condition, use it directly but validate it
        // Only remove semicolons and double quotes, keep single quotes for SQL literals
        const sanitizedCondition = dateRange.replace(/[;"]/g, ''); // Basic sanitization
        // If it already contains adp.date, use it as is, otherwise add the comparison
        if (sanitizedCondition.includes('adp.date')) {
          whereConditions.push(`(${sanitizedCondition})`);
        } else {
          whereConditions.push(`adp.date >= (${sanitizedCondition})`);
        }
      } else {
        // It's just a date value, use parameterized query
        whereConditions.push(`adp.date >= $${paramIndex}`);
        queryParams.push(dateRange);
        paramIndex++;
      }
    } else {
      // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
      whereConditions.push("adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '7 days'");
    }

    // Add ad name filter
    if (adNameFilter && adNameFilter.keywords && adNameFilter.keywords.length > 0) {
      const keywordConditions = adNameFilter.keywords.map((keyword, index) => {
        const condition = `a.name ILIKE $${paramIndex + index}`;
        queryParams.push(`%${keyword}%`);
        return condition;
      });

      const logic = adNameFilter.logic || 'AND';
      const keywordClause = keywordConditions.join(` ${logic} `);
      
      // Update paramIndex for next use
      paramIndex += adNameFilter.keywords.length;
      
      // Apply include/exclude mode
      if (adNameFilter.mode === 'exclude') {
        whereConditions.push(`NOT (${keywordClause})`);
      } else {
        whereConditions.push(keywordClause);
      }
    }

    // Build date condition separately for the JOIN
    const dateCondition = whereConditions.find(cond => cond.includes('adp.date'));
    const otherConditions = whereConditions.filter(cond => !cond.includes('adp.date'));
    const whereClause = otherConditions.length > 0 ? otherConditions.join(' AND ') : '1=1';

    const query = `
      SELECT 
        a.raw_ad_id,
        a.name as ad_name,
        a.extend_info,
        COALESCE(SUM(adp.spend), 0) as total_spend,
        COALESCE(SUM(adp.impressions), 0) as total_impressions,
        COALESCE(SUM(adp.clicks), 0) as total_clicks,
        COALESCE(SUM(adp.purchases), 0) as total_purchases,
        COALESCE(SUM(adp.purchase_value), 0) as total_revenue,
        CASE 
          WHEN COALESCE(SUM(adp.clicks), 0) > 0 THEN ROUND((COALESCE(SUM(adp.purchases), 0)::float / COALESCE(SUM(adp.clicks), 0) * 100)::numeric, 2)
          ELSE 0 
        END as conversion_rate,
        CASE 
          WHEN COALESCE(SUM(adp.spend), 0) > 0 THEN ROUND((COALESCE(SUM(adp.purchase_value), 0)::float / COALESCE(SUM(adp.spend), 0))::numeric, 2)
          ELSE 0 
        END as roas
      FROM t_ad a
      LEFT JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id ${dateCondition ? 'AND ' + dateCondition : ''}
      WHERE ${whereClause}
      GROUP BY a.raw_ad_id, a.name, a.extend_info
      HAVING COALESCE(SUM(adp.spend), 0) > 0
      ORDER BY roas DESC
    `;

    const result = await pool.query(query, queryParams);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching copy data:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get ad data for URL clustering
 */
router.post('/url-data', async (req, res) => {
  try {
    const { accountId, dateRange, adNameFilter } = req.body;
    
    console.log(`📊 URL Data Request:`, { accountId, dateRange, adNameFilter });

    let whereConditions = ['a.raw_account_id = $1'];
    let queryParams = [accountId];
    let paramIndex = 2;

    // Add date range condition
    if (dateRange && typeof dateRange === 'string') {
      console.log(`📊 URL Data - dateRange provided: "${dateRange}"`);
      // Check if dateRange is a complete SQL condition or just a date value
      if (dateRange.includes('adp.date') || dateRange.includes('CURRENT_DATE') || dateRange.includes('INTERVAL')) {
        // It's a complete SQL condition, use it directly but validate it
        // Only remove semicolons and double quotes, keep single quotes for SQL literals
        const sanitizedCondition = dateRange.replace(/[;"]/g, ''); // Basic sanitization
        console.log(`📊 URL Data - using sanitized condition: "adp.date >= (${sanitizedCondition})"`);
        // If it already contains adp.date, use it as is, otherwise add the comparison
        if (sanitizedCondition.includes('adp.date')) {
          whereConditions.push(`(${sanitizedCondition})`);
        } else {
          whereConditions.push(`adp.date >= (${sanitizedCondition})`);
        }
      } else {
        // It's just a date value, use parameterized query
        console.log(`📊 URL Data - using parameterized query with date: "${dateRange}"`);
        whereConditions.push(`adp.date >= $${paramIndex}`);
        queryParams.push(dateRange);
        paramIndex++;
      }
    } else {
      console.log(`📊 URL Data - NO dateRange provided, using default: 7 days`);
      // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
      whereConditions.push("adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '7 days'");
    }

    // Add ad name filter
    if (adNameFilter && adNameFilter.keywords && adNameFilter.keywords.length > 0) {
      const keywordConditions = adNameFilter.keywords.map((keyword, index) => {
        const condition = `a.name ILIKE $${paramIndex + index}`;
        queryParams.push(`%${keyword}%`);
        return condition;
      });

      const logic = adNameFilter.logic || 'AND';
      const keywordClause = keywordConditions.join(` ${logic} `);
      
      // Update paramIndex for next use
      paramIndex += adNameFilter.keywords.length;
      
      // Apply include/exclude mode
      if (adNameFilter.mode === 'exclude') {
        whereConditions.push(`NOT (${keywordClause})`);
      } else {
        whereConditions.push(keywordClause);
      }
    }

    // Build date condition separately for the JOIN
    const dateCondition = whereConditions.find(cond => cond.includes('adp.date'));
    const otherConditions = whereConditions.filter(cond => !cond.includes('adp.date'));
    
    console.log('📊 URL Data - ALL whereConditions:', whereConditions);
    console.log('📊 URL Data - Date condition for JOIN:', dateCondition);
    console.log('📊 URL Data - Other WHERE conditions:', otherConditions);
    
    const whereClause = otherConditions.length > 0 ? otherConditions.join(' AND ') : '1=1';
    
    console.log('📊 URL Data - Final JOIN clause will be:', 
      `LEFT JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id ${dateCondition ? 'AND ' + dateCondition : ''}`);
    console.log('📊 URL Data - Final WHERE clause will be:', whereClause);
    
    const query = `
      WITH ad_performance AS (
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          a.extend_info,
          COALESCE(SUM(adp.spend), 0) as total_spend,
          COALESCE(SUM(adp.impressions), 0) as total_impressions,
          COALESCE(SUM(adp.clicks), 0) as total_clicks,
          COALESCE(SUM(adp.purchases), 0) as total_purchases,
          COALESCE(SUM(adp.purchase_value), 0) as total_revenue
        FROM t_ad a
        LEFT JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id ${dateCondition ? 'AND ' + dateCondition : ''}
        WHERE ${whereClause}
        AND extend_info IS NOT NULL
        AND jsonb_typeof(extend_info::jsonb) = 'array'
        GROUP BY a.raw_ad_id, a.name, a.extend_info
        HAVING COALESCE(SUM(adp.spend), 0) > 0
      ),
      url_extraction AS (
        SELECT 
          ap.*,
          jsonb_array_elements(ap.extend_info::jsonb) as link_data
        FROM ad_performance ap
      ),
      url_flattening AS (
        SELECT 
          raw_ad_id,
          ad_name,
          extend_info,
          total_spend,
          total_impressions,
          total_clicks,
          total_purchases,
          total_revenue,
          link_data->>'link_url' as url
        FROM url_extraction
        WHERE link_data->>'link_url' IS NOT NULL
        AND link_data->>'link_url' ILIKE '%http%'
      ),
      url_cleaning AS (
        SELECT 
          raw_ad_id,
          ad_name,
          extend_info,
          total_spend,
          total_impressions,
          total_clicks,
          total_purchases,
          total_revenue,
          CASE 
            WHEN url ILIKE '%/collections/%' THEN 'Collection'
            WHEN url ILIKE '%/products/%' THEN 'Product'
            WHEN url ILIKE '%/pages/%' THEN 'Landing'
            WHEN url ~ '^https?://[^/]+/?$' OR url ~ '^https?://[^/]+/\\s*$' THEN 'Homepage'
            ELSE 'Other'
          END as url_type,
          regexp_replace(
            regexp_replace(
              regexp_replace(url, '\\?.*$', ''),
              '#.*$', ''
            ),
            '/$', ''
          ) as clean_url
        FROM url_flattening
        WHERE url IS NOT NULL
      )
      SELECT DISTINCT ON (raw_ad_id)
        raw_ad_id,
        ad_name,
        extend_info,
        clean_url,
        url_type,
        total_spend,
        total_impressions,
        total_clicks,
        total_purchases,
        total_revenue,
        CASE 
          WHEN total_clicks > 0 THEN ROUND((total_purchases::float / total_clicks * 100)::numeric, 2)
          ELSE 0 
        END as conversion_rate,
        CASE 
          WHEN total_spend > 0 THEN ROUND((total_revenue::float / total_spend)::numeric, 2)
          ELSE 0 
        END as roas
      FROM url_cleaning
      WHERE clean_url IS NOT NULL 
      AND clean_url != ''
      ORDER BY raw_ad_id, roas DESC
    `;

    const result = await pool.query(query, queryParams);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching URL data:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Discover copy patterns using LLM
 */
router.post('/discover-copy-patterns', async (req, res) => {
  try {
    const { adData } = req.body;
    
    if (!adData || adData.length === 0) {
      return res.json([]);
    }

    const sampleSize = Math.min(200, adData.length);
    const sampleData = adData.slice(0, sampleSize);

    const prompt = `
You are an expert marketing analyst. I need you to discover patterns in ad names for clustering analysis.

For each ad, I have:
- Ad name (campaign/creative name)

Please analyze these ad names and identify 6-8 common patterns that could be used for clustering. Look for:
1. Campaign themes (seasonal, product launches, sales, etc.)
2. Brand collaborations or partnerships
3. Product categories or types
4. Performance levels (high/medium/low spend, ROAS)
5. Target audience indicators
6. Creative formats or styles

Return your analysis as a JSON object with this structure:
{
  "patterns": [
    {
      "name": "Pattern Name",
      "description": "Brief description of this pattern",
      "characteristics": ["key characteristic 1", "key characteristic 2"],
      "example_names": ["example ad name 1", "example ad name 2"],
      "regex_pattern": "regex pattern to match this type"
    }
  ]
}

Here are the ad names to analyze:

${JSON.stringify(sampleData.map(ad => ({
  ad_name: ad.ad_name
})), null, 2)}
`;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-5-20250929",
      max_tokens: 20000,
      temperature: 0.1,
      messages: [{
        role: "user",
        content: prompt
      }]
    });

    const content = response.content[0].text;
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      throw new Error('No JSON found in LLM response');
    }
    
    const patternData = JSON.parse(jsonMatch[0]);
    res.json(patternData.patterns || []);
    
  } catch (error) {
    console.error('Error discovering copy patterns:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Discover URL patterns using LLM
 */
router.post('/discover-url-patterns', async (req, res) => {
  try {
    const { adData } = req.body;
    
    if (!adData || adData.length === 0) {
      return res.json([]);
    }

    // Extract unique URLs
    const uniqueUrls = [...new Set(adData.map(ad => ad.clean_url).filter(url => url))];
    
    if (uniqueUrls.length === 0) {
      return res.json([]);
    }

    const prompt = `
You are an expert marketing analyst. I need you to discover URL patterns for clustering analysis.

I have a list of landing page URLs from ads. Please analyze these URLs and identify 6-8 common patterns that could be used for clustering. Look for:
1. URL structure patterns (/collections/, /products/, etc.)
2. Product categories or types
3. Brand or campaign themes
4. Seasonal or promotional indicators
5. Target audience segments
6. Product features or benefits

Return your analysis as a JSON object with this structure:
{
  "patterns": [
    {
      "name": "Pattern Name",
      "description": "Brief description of this pattern",
      "characteristics": ["key characteristic 1", "key characteristic 2"],
      "example_urls": ["example url 1", "example url 2"],
      "url_pattern": "URL pattern to match this type"
    }
  ]
}

Here are the URLs to analyze:

${JSON.stringify(uniqueUrls.slice(0, 50), null, 2)}
`;

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-5-20250929",
      max_tokens: 20000,
      temperature: 0.1,
      messages: [{
        role: "user",
        content: prompt
      }]
    });

    const content = response.content[0].text;
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      throw new Error('No JSON found in LLM response');
    }
    
    const patternData = JSON.parse(jsonMatch[0]);
    res.json(patternData.patterns || []);
    
  } catch (error) {
    console.error('Error discovering URL patterns:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Cluster ads by copy content
 */
router.post('/cluster-by-copy', async (req, res) => {
  try {
    const { adData, patterns } = req.body;
    
    if (!adData || adData.length === 0) {
      return res.json({ clusters: [], insights: [], recommendations: [] });
    }

    // No limit with new model capacity - process all ads
    const processedAdData = adData;
    console.log(`🔍 Processing all ${adData.length} ads for clustering`);

    // For large datasets, use a more efficient approach
    const isLargeDataset = processedAdData.length > 100;
    
    const prompt = isLargeDataset ? `
Cluster ${processedAdData.length} ads into 6-15 groups by copy content patterns. Return complete, valid JSON only.

**CATEGORY NAMING RULES:**
- Use clear, business-friendly names like "Holiday Promotions", "Product Features", "Brand Campaigns", "Seasonal Offers"
- DO NOT use raw ad names or technical identifiers as category names
- Group by marketing themes, product categories, campaign types, or promotional strategies
- Avoid using quotes in category names - use simple text only

**CRITICAL: Return categories list and ad-to-category mapping format.**

**IMPORTANT: Return ONLY valid, complete JSON. Ensure all JSON structures are properly closed with closing braces.**
**CRITICAL: Use proper JSON escaping - no unescaped quotes within string values.**

**MANDATORY MAPPING REQUIREMENT:**
- You MUST include exactly ${processedAdData.length} entries in ad_category_mapping
- Each ad index from 0 to ${processedAdData.length - 1} MUST be mapped to a category_id
- The mapping must be complete: {"0": category_id, "1": category_id, ..., "${processedAdData.length - 1}": category_id}
- NO ad index can be missing from the mapping

Format: {
  "categories": [
    {"category_id": 0, "theme_name": "Clear Business Theme", "description": "Theme description"}
  ],
  "ad_category_mapping": {
    "0": 0,
    "1": 0,
    "2": 1,
    ... (continue for ALL ${processedAdData.length} ads)
  },
  "insights": ["Key insight 1", "Key insight 2"],
  "recommendations": ["Recommendation 1", "Recommendation 2"]
}

Ads: ${processedAdData.map((ad, index) => `${index}:${ad.raw_ad_id}:${ad.ad_name}`).join('|')}

**FINAL REMINDER: Your response must be complete, valid JSON that ends with }}. Map each ad index to a category_id. Use simple text in category names without quotes. The ad_category_mapping MUST contain exactly ${processedAdData.length} entries.**

JSON:` : `
Cluster ${processedAdData.length} ads into 6-15 groups by copy content patterns. Return complete, valid JSON only.

**CATEGORY NAMING RULES:**
- Use clear, business-friendly names like "Holiday Promotions", "Product Features", "Brand Campaigns", "Seasonal Offers"
- DO NOT use raw ad names or technical identifiers as category names
- Group by marketing themes, product categories, campaign types, or promotional strategies
- Avoid using quotes in category names - use simple text only

**CRITICAL: Return categories list and ad-to-category mapping format.**

**IMPORTANT: Return ONLY valid, complete JSON. Ensure all JSON structures are properly closed with closing braces.**
**CRITICAL: Use proper JSON escaping - no unescaped quotes within string values.**

**MANDATORY MAPPING REQUIREMENT:**
- You MUST include exactly ${processedAdData.length} entries in ad_category_mapping
- Each ad index from 0 to ${processedAdData.length - 1} MUST be mapped to a category_id
- The mapping must be complete: {"0": category_id, "1": category_id, ..., "${processedAdData.length - 1}": category_id}
- NO ad index can be missing from the mapping

Format: {
  "categories": [
    {"category_id": 0, "theme_name": "Clear Business Theme", "description": "Theme description"}
  ],
  "ad_category_mapping": {
    "0": 0,
    "1": 0,
    "2": 1,
    ... (continue for ALL ${processedAdData.length} ads)
  },
  "insights": ["Key insight 1", "Key insight 2"],
  "recommendations": ["Recommendation 1", "Recommendation 2"]
}

Ads: ${processedAdData.map((ad, index) => `${index}:${ad.raw_ad_id}:${ad.ad_name}`).join('|')}

**FINAL REMINDER: Your response must be complete, valid JSON that ends with }}. Map each ad index to a category_id. Use simple text in category names without quotes. The ad_category_mapping MUST contain exactly ${processedAdData.length} entries.**

JSON:
`;

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
    const result = await model.generateContent(prompt);
    const content = result.response.text();
    console.log('🔍 LLM Response length:', content.length);
    console.log('🔍 LLM Response preview:', content.substring(0, 200));
    
    // Extract JSON from markdown code blocks if present
    let jsonContent = content;
    
    // First try to extract from markdown code blocks
    const codeBlockMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (codeBlockMatch) {
      jsonContent = codeBlockMatch[1];
    } else {
      // Try to find the main JSON object by looking for the opening brace
      const jsonStart = content.indexOf('{');
      if (jsonStart === -1) {
        console.error('🔍 No JSON found in LLM response. Full response:', content);
        throw new Error('No JSON found in LLM response');
      }
      
      // Find the matching closing brace by counting braces
      let braceCount = 0;
      let jsonEnd = -1;
      for (let i = jsonStart; i < content.length; i++) {
        if (content[i] === '{') braceCount++;
        if (content[i] === '}') braceCount--;
        if (braceCount === 0) {
          jsonEnd = i;
          break;
        }
      }
      
      if (jsonEnd === -1) {
        console.error('🔍 Incomplete JSON in LLM response. Full response:', content);
        throw new Error('Incomplete JSON in LLM response');
      }
      
      jsonContent = content.substring(jsonStart, jsonEnd + 1);
    }
    
    console.log('🔍 JSON content length:', jsonContent.length);
    console.log('🔍 JSON content preview:', jsonContent.substring(0, 500));
    
    let clusterData;
    try {
      clusterData = JSON.parse(jsonContent);
      console.log('🔍 JSON parsing successful');
      
      // Handle new mapping format
      if (clusterData.categories && clusterData.ad_category_mapping) {
        console.log('🔍 Using new mapping format - categories:', clusterData.categories?.length || 0);
        console.log('🔍 Ad mappings:', Object.keys(clusterData.ad_category_mapping).length);
        
        // Convert mapping format to old cluster format for compatibility
        const clusters = [];
        const categoryMap = {};
        
        // Create category map
        clusterData.categories.forEach(cat => {
          categoryMap[cat.category_id] = {
            name: cat.theme_name,
            description: cat.description,
            ads: []
          };
        });
        
        // Group ads by category
        Object.entries(clusterData.ad_category_mapping).forEach(([adIndex, categoryId]) => {
          const ad = processedAdData[parseInt(adIndex)];
          if (ad && categoryMap[categoryId]) {
            categoryMap[categoryId].ads.push(ad.raw_ad_id);
          }
        });
        
        // Convert to cluster format
        Object.values(categoryMap).forEach(category => {
          if (category.ads.length > 0) {
            clusters.push({
              name: category.name,
              ads: category.ads,
              description: category.description,
              characteristics: ["Copy patterns"],
              copy_examples: [],
              common_themes: ["Copy clustering"]
            });
          }
        });
        
        clusterData = { clusters, insights: clusterData.insights || [], recommendations: clusterData.recommendations || [] };
        console.log('🔍 Converted to cluster format - clusters:', clusters.length);
      } else {
        console.log('🔍 Using legacy format - clusters:', clusterData.clusters?.length || 0);
        console.log('🔍 First cluster structure:', JSON.stringify(clusterData.clusters?.[0], null, 2));
        console.log('🔍 All cluster names:', clusterData.clusters?.map(c => c.name || 'unnamed'));
      }
    } catch (error) {
      console.error('🔍 JSON parsing failed:', error.message);
      console.log('🔍 JSON that failed:', jsonContent.substring(0, 1000));
      
      // Try to extract partial data as fallback
      try {
        console.log('🔍 Attempting to extract partial cluster data...');
        
        // Look for cluster patterns more robustly
        const clusterPattern = /"clusters"\s*:\s*\[([\s\S]*?)\]/;
        const clusterMatch = cleanedJson.match(clusterPattern);
        
        if (clusterMatch) {
          const clusterArrayContent = clusterMatch[1];
          console.log('🔍 Found cluster array content, length:', clusterArrayContent.length);
          
          // Extract cluster objects more carefully
          const clusters = [];
          let currentCluster = '';
          let braceCount = 0;
          let inString = false;
          let escapeNext = false;
          
          for (let i = 0; i < clusterArrayContent.length; i++) {
            const char = clusterArrayContent[i];
            
            if (escapeNext) {
              escapeNext = false;
              currentCluster += char;
              continue;
            }
            
            if (char === '\\') {
              escapeNext = true;
              currentCluster += char;
              continue;
            }
            
            if (char === '"' && !escapeNext) {
              inString = !inString;
            }
            
            currentCluster += char;
            
            if (!inString) {
              if (char === '{') {
                if (braceCount === 0) {
                  currentCluster = char; // Start fresh cluster
                }
                braceCount++;
              } else if (char === '}') {
                braceCount--;
                if (braceCount === 0) {
                  // Complete cluster found
                  try {
                    const clusterObj = JSON.parse(currentCluster);
                    if (clusterObj.name && clusterObj.ads && Array.isArray(clusterObj.ads)) {
                      // Clean up the ads array - remove duplicates and invalid entries
                      const cleanAds = [...new Set(clusterObj.ads.filter(ad => 
                        ad && typeof ad === 'string' && ad.trim().length > 0
                      ))];
                      
                      if (cleanAds.length > 0) {
                        clusters.push({
                          name: clusterObj.name,
                          ads: cleanAds,
                          description: clusterObj.description || "Copy-based cluster",
                          characteristics: clusterObj.characteristics || ["Copy patterns"],
                          copy_examples: clusterObj.copy_examples || [],
                          common_themes: clusterObj.common_themes || ["Copy clustering"]
                        });
                        console.log(`🔍 Extracted cluster: ${clusterObj.name} with ${cleanAds.length} ads`);
                      }
                    }
                  } catch (parseError) {
                    console.log('🔍 Skipping malformed cluster:', parseError.message);
                    // Try to extract at least the name and ads manually
                    const nameMatch = currentCluster.match(/"name"\s*:\s*"([^"]+)"/);
                    const adsMatch = currentCluster.match(/"ads"\s*:\s*\[([^\]]+)\]/);
                    
                    if (nameMatch && adsMatch) {
                      const clusterName = nameMatch[1];
                      const adsString = adsMatch[1];
                      const ads = adsString.match(/"([^"]+)"/g)?.map(ad => ad.replace(/"/g, '')) || [];
                      
                      if (ads.length > 0) {
                        clusters.push({
                          name: clusterName,
                          ads: ads,
                          description: "Manually extracted cluster",
                          characteristics: ["Copy patterns"],
                          copy_examples: [],
                          common_themes: ["Copy clustering"]
                        });
                        console.log(`🔍 Manually extracted cluster: ${clusterName} with ${ads.length} ads`);
                      }
                    }
                  }
                  currentCluster = '';
                }
              }
            }
          }
          
          if (clusters.length > 0) {
            console.log(`🔍 Successfully extracted ${clusters.length} clusters from malformed JSON`);
            clusterData = { clusters };
          } else {
            throw new Error('No valid clusters found in malformed JSON');
          }
        } else {
          throw new Error(`No cluster array found in JSON`);
        }
      } catch (fallbackError) {
        console.error('🔍 Fallback parsing also failed:', fallbackError.message);
        throw new Error(`JSON parsing failed: ${error.message}`);
      }
    }
    
    // Clean up ads array - extract only ad IDs if they contain names
    if (clusterData.clusters) {
      clusterData.clusters.forEach(cluster => {
        if (cluster.ads) {
          cluster.ads = cleanAdsArray(cluster.ads);
        }
      });
    }
    
    // Validate that all ads are clustered
    const totalAdsClustered = clusterData.clusters?.reduce((sum, cluster) => sum + (cluster.ads?.length || 0), 0) || 0;
    if (totalAdsClustered < adData.length) {
      console.warn(`⚠️ LLM only clustered ${totalAdsClustered} out of ${adData.length} ads (${((totalAdsClustered/adData.length)*100).toFixed(1)}% coverage)`);
    }
    
    // Post-process clusters to add performance data and expected fields
    if (clusterData.clusters) {
      clusterData.clusters = clusterData.clusters.map(cluster => {
        // Add theme_name if not present
        if (!cluster.theme_name) {
          cluster.theme_name = cluster.name;
        }
        
        // Calculate performance metrics for ads in this cluster
        if (cluster.ads && cluster.ads.length > 0) {
          const clusterAdData = adData.filter(ad => cluster.ads.includes(ad.raw_ad_id));
          
          // Add ad names to cluster
          cluster.adNames = clusterAdData.map(ad => ad.ad_name || ad.raw_ad_id);
          
          // Use total number of ads in cluster (including those without performance data) for average calculation
          const totalAdCount = cluster.ads.length;
          
          if (clusterAdData.length > 0 || totalAdCount > 0) {
            const totalSpend = clusterAdData.reduce((sum, ad) => sum + (parseFloat(ad.total_spend) || 0), 0);
            const totalRevenue = clusterAdData.reduce((sum, ad) => sum + (parseFloat(ad.total_revenue) || 0), 0);
            const totalClicks = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_clicks) || 0), 0);
            const totalPurchases = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_purchases) || 0), 0);
            const totalImpressions = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_impressions) || 0), 0);
            
            cluster.performance = {
              avg_roas: totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : 0,
              avg_ctr: totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : 0,
              avg_cvr: totalClicks > 0 ? ((totalPurchases / totalClicks) * 100).toFixed(2) : 0,
              avg_cpa: totalPurchases > 0 ? (totalSpend / totalPurchases).toFixed(2) : 0,
              total_spend: totalSpend.toFixed(2),
              total_revenue: totalRevenue.toFixed(2),
              // Use total ad count (all ads in cluster) for average, including those with $0 spend
              avg_spend: totalAdCount > 0 ? (totalSpend / totalAdCount).toFixed(2) : 0,
              avg_revenue: totalAdCount > 0 ? (totalRevenue / totalAdCount).toFixed(2) : 0
            };
          }
        }
        
        return cluster;
      });
      
      // Log successful clustering
      console.log(`📊 Successfully clustered ${processedAdData.length} ads into ${clusterData.clusters.length} clusters`);
    }
    
    res.json(clusterData);
    
  } catch (error) {
    console.error('Error clustering by copy:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Cluster ads by URL
 */
router.post('/cluster-by-url', async (req, res) => {
  try {
    const { adData, patterns } = req.body;
    
    if (!adData || adData.length === 0) {
      return res.json({ clusters: [], insights: [], recommendations: [] });
    }

    // No limit with new model capacity - process all ads
    const processedAdData = adData;
    console.log(`🔍 Processing all ${adData.length} ads for URL clustering`);
    console.log(`📊 Sample ad data for date range verification:`, {
      sampleAd: adData[0] ? {
        name: adData[0].ad_name,
        spend: adData[0].total_spend,
        revenue: adData[0].total_revenue
      } : 'No ads'
    });
    
    const prompt = `
Cluster ${processedAdData.length} ads into 6-15 groups by URL patterns. Return complete, valid JSON only.

**CATEGORY NAMING RULES:**
- Use clear, business-friendly names like "Product Collections", "Category Pages", "Brand Campaigns", "Seasonal Offers"
- DO NOT use raw ad names or technical identifiers as category names
- Group by URL structure, product categories, campaign types, or promotional strategies
- Avoid using quotes in category names - use simple text only

**CRITICAL: Return categories list and ad-to-category mapping format.**

**IMPORTANT: Return ONLY valid, complete JSON. Ensure all JSON structures are properly closed with closing braces.**
**CRITICAL: Use proper JSON escaping - no unescaped quotes within string values.**

**MANDATORY MAPPING REQUIREMENT:**
- You MUST include exactly ${processedAdData.length} entries in ad_category_mapping
- Each ad index from 0 to ${processedAdData.length - 1} MUST be mapped to a category_id
- The mapping must be complete: {"0": category_id, "1": category_id, ..., "${processedAdData.length - 1}": category_id}
- NO ad index can be missing from the mapping

Format: {
  "categories": [
    {"category_id": 0, "theme_name": "Clear Business Theme", "description": "Theme description"}
  ],
  "ad_category_mapping": {
    "0": 0,
    "1": 0,
    "2": 1,
    ... (continue for ALL ${processedAdData.length} ads)
  },
  "insights": ["Key insight 1", "Key insight 2"],
  "recommendations": ["Recommendation 1", "Recommendation 2"]
}

Ads: ${processedAdData.map((ad, index) => `${index}:${ad.raw_ad_id}:${ad.clean_url}`).join('|')}

**FINAL REMINDER: Your response must be complete, valid JSON that ends with }}. Map each ad index to a category_id. Use simple text in category names without quotes. The ad_category_mapping MUST contain exactly ${processedAdData.length} entries.**

JSON:
`;

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
    const result = await model.generateContent(prompt);
    const content = result.response.text();
    console.log('🔍 LLM Response length:', content.length);
    console.log('🔍 LLM Response preview:', content.substring(0, 200));
    
    // Extract JSON from markdown code blocks if present
    let jsonContent = content;
    
    // First try to extract from markdown code blocks
    const codeBlockMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (codeBlockMatch) {
      jsonContent = codeBlockMatch[1];
    } else {
      // Try to find the main JSON object by looking for the opening brace
      const jsonStart = content.indexOf('{');
      if (jsonStart === -1) {
        console.error('🔍 No JSON found in LLM response. Full response:', content);
        throw new Error('No JSON found in LLM response');
      }
      
      // Find the matching closing brace by counting braces
      let braceCount = 0;
      let jsonEnd = -1;
      for (let i = jsonStart; i < content.length; i++) {
        if (content[i] === '{') braceCount++;
        if (content[i] === '}') braceCount--;
        if (braceCount === 0) {
          jsonEnd = i;
          break;
        }
      }
      
      if (jsonEnd === -1) {
        console.error('🔍 Incomplete JSON in LLM response. Full response:', content);
        throw new Error('Incomplete JSON in LLM response');
      }
      
      jsonContent = content.substring(jsonStart, jsonEnd + 1);
    }
    
    console.log('🔍 JSON content length:', jsonContent.length);
    console.log('🔍 JSON content preview:', jsonContent.substring(0, 500));
    
    let clusterData;
    try {
      clusterData = JSON.parse(jsonContent);
      console.log('🔍 JSON parsing successful');
      
      // Handle new mapping format
      if (clusterData.categories && clusterData.ad_category_mapping) {
        console.log('🔍 Using new mapping format - categories:', clusterData.categories?.length || 0);
        console.log('🔍 Ad mappings:', Object.keys(clusterData.ad_category_mapping).length);
        
        // Convert mapping format to old cluster format for compatibility
        const clusters = [];
        const categoryMap = {};
        
        // Create category map
        clusterData.categories.forEach(cat => {
          categoryMap[cat.category_id] = {
            name: cat.theme_name,
            description: cat.description,
            ads: []
          };
        });
        
        // Group ads by category
        Object.entries(clusterData.ad_category_mapping).forEach(([adIndex, categoryId]) => {
          const ad = processedAdData[parseInt(adIndex)];
          if (ad && categoryMap[categoryId]) {
            categoryMap[categoryId].ads.push(ad.raw_ad_id);
          }
        });
        
        // Convert to cluster format
        Object.values(categoryMap).forEach(category => {
          if (category.ads.length > 0) {
            clusters.push({
              name: category.name,
              ads: category.ads,
              description: category.description,
              characteristics: ["URL patterns"],
              url_types: ["URL clustering"],
              common_themes: ["URL clustering"]
            });
          }
        });
        
        clusterData = { clusters, insights: clusterData.insights || [], recommendations: clusterData.recommendations || [] };
        console.log('🔍 Converted to cluster format - clusters:', clusters.length);
      } else {
        console.log('🔍 Using legacy format - clusters:', clusterData.clusters?.length || 0);
        console.log('🔍 First cluster structure:', JSON.stringify(clusterData.clusters?.[0], null, 2));
        console.log('🔍 All cluster names:', clusterData.clusters?.map(c => c.name || 'unnamed'));
      }
    } catch (error) {
      console.error('🔍 JSON parsing failed:', error.message);
      console.log('🔍 JSON that failed:', jsonContent.substring(0, 1000));
      
      // Try to extract partial data as fallback
      try {
        console.log('🔍 Attempting to extract partial cluster data...');
        
        // Look for cluster patterns more robustly
        const clusterPattern = /"clusters"\s*:\s*\[([\s\S]*?)\]/;
        const clusterMatch = cleanedJson.match(clusterPattern);
        
        if (clusterMatch) {
          const clusterArrayContent = clusterMatch[1];
          console.log('🔍 Found cluster array content, length:', clusterArrayContent.length);
          
          // Extract cluster objects more carefully
          const clusters = [];
          let currentCluster = '';
          let braceCount = 0;
          let inString = false;
          let escapeNext = false;
          
          for (let i = 0; i < clusterArrayContent.length; i++) {
            const char = clusterArrayContent[i];
            
            if (escapeNext) {
              escapeNext = false;
              currentCluster += char;
              continue;
            }
            
            if (char === '\\') {
              escapeNext = true;
              currentCluster += char;
              continue;
            }
            
            if (char === '"' && !escapeNext) {
              inString = !inString;
            }
            
            currentCluster += char;
            
            if (!inString) {
              if (char === '{') {
                if (braceCount === 0) {
                  currentCluster = char; // Start fresh cluster
                }
                braceCount++;
              } else if (char === '}') {
                braceCount--;
                if (braceCount === 0) {
                  // Complete cluster found
                  try {
                    const clusterObj = JSON.parse(currentCluster);
                    if (clusterObj.name && clusterObj.ads && Array.isArray(clusterObj.ads)) {
                      // Clean up the ads array - remove duplicates and invalid entries
                      const cleanAds = [...new Set(clusterObj.ads.filter(ad => 
                        ad && typeof ad === 'string' && ad.trim().length > 0
                      ))];
                      
                      if (cleanAds.length > 0) {
                        clusters.push({
                          name: clusterObj.name,
                          ads: cleanAds,
                          description: clusterObj.description || "URL-based cluster",
                          characteristics: clusterObj.characteristics || ["URL patterns"],
                          url_types: clusterObj.url_types || ["Unknown"],
                          common_themes: clusterObj.common_themes || ["URL clustering"]
                        });
                        console.log(`🔍 Extracted cluster: ${clusterObj.name} with ${cleanAds.length} ads`);
                      }
                    }
                  } catch (parseError) {
                    console.log('🔍 Skipping malformed cluster:', parseError.message);
                    // Try to extract at least the name and ads manually
                    const nameMatch = currentCluster.match(/"name"\s*:\s*"([^"]+)"/);
                    const adsMatch = currentCluster.match(/"ads"\s*:\s*\[([^\]]+)\]/);
                    
                    if (nameMatch && adsMatch) {
                      const clusterName = nameMatch[1];
                      const adsString = adsMatch[1];
                      const ads = adsString.match(/"([^"]+)"/g)?.map(ad => ad.replace(/"/g, '')) || [];
                      
                      if (ads.length > 0) {
                        clusters.push({
                          name: clusterName,
                          ads: ads,
                          description: "Manually extracted cluster",
                          characteristics: ["URL patterns"],
                          url_types: ["Unknown"],
                          common_themes: ["URL clustering"]
                        });
                        console.log(`🔍 Manually extracted cluster: ${clusterName} with ${ads.length} ads`);
                      }
                    }
                  }
                  currentCluster = '';
                }
              }
            }
          }
          
          if (clusters.length > 0) {
            console.log(`🔍 Successfully extracted ${clusters.length} clusters from malformed JSON`);
            clusterData = { clusters };
          } else {
            throw new Error('No valid clusters found in malformed JSON');
          }
        } else {
          throw new Error(`No cluster array found in JSON`);
        }
      } catch (fallbackError) {
        console.error('🔍 Fallback parsing also failed:', fallbackError.message);
        throw new Error(`JSON parsing failed: ${error.message}`);
      }
    }
    
    // Clean up ads array - extract only ad IDs if they contain names
    if (clusterData.clusters) {
      clusterData.clusters.forEach(cluster => {
        if (cluster.ads) {
          cluster.ads = cleanAdsArray(cluster.ads);
        }
      });
    }
    
    // Validate that all ads are clustered
    const totalAdsClustered = clusterData.clusters?.reduce((sum, cluster) => sum + (cluster.ads?.length || 0), 0) || 0;
    if (totalAdsClustered < adData.length) {
      console.warn(`⚠️ LLM only clustered ${totalAdsClustered} out of ${adData.length} ads (${((totalAdsClustered/adData.length)*100).toFixed(1)}% coverage)`);
    }
    
    // Post-process clusters to add performance data and expected fields
    if (clusterData.clusters) {
      clusterData.clusters = clusterData.clusters.map(cluster => {
        // Add theme_name if not present
        if (!cluster.theme_name) {
          cluster.theme_name = cluster.name;
        }
        
        // Calculate performance metrics for ads in this cluster
        if (cluster.ads && cluster.ads.length > 0) {
          const clusterAdData = adData.filter(ad => cluster.ads.includes(ad.raw_ad_id));
          
          // Add ad names to cluster
          cluster.adNames = clusterAdData.map(ad => ad.ad_name || ad.raw_ad_id);
          
          // Use total number of ads in cluster (including those without performance data) for average calculation
          const totalAdCount = cluster.ads.length;
          
          if (clusterAdData.length > 0 || totalAdCount > 0) {
            const totalSpend = clusterAdData.reduce((sum, ad) => sum + (parseFloat(ad.total_spend) || 0), 0);
            const totalRevenue = clusterAdData.reduce((sum, ad) => sum + (parseFloat(ad.total_revenue) || 0), 0);
            const totalClicks = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_clicks) || 0), 0);
            const totalPurchases = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_purchases) || 0), 0);
            const totalImpressions = clusterAdData.reduce((sum, ad) => sum + (parseInt(ad.total_impressions) || 0), 0);
            
            cluster.performance = {
              avg_roas: totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(2) : 0,
              avg_ctr: totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : 0,
              avg_cvr: totalClicks > 0 ? ((totalPurchases / totalClicks) * 100).toFixed(2) : 0,
              avg_cpa: totalPurchases > 0 ? (totalSpend / totalPurchases).toFixed(2) : 0,
              total_spend: totalSpend.toFixed(2),
              total_revenue: totalRevenue.toFixed(2),
              // Use total ad count (all ads in cluster) for average, including those with $0 spend
              avg_spend: totalAdCount > 0 ? (totalSpend / totalAdCount).toFixed(2) : 0,
              avg_revenue: totalAdCount > 0 ? (totalRevenue / totalAdCount).toFixed(2) : 0
            };
          }
        }
        
        return cluster;
      });
    }
    
    res.json(clusterData);
    
  } catch (error) {
    console.error('Error clustering by URL:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get creative data for ads
 */
router.post('/creative-data', async (req, res) => {
  try {
    const { adIds } = req.body;
    
    if (!adIds || adIds.length === 0) {
      return res.json([]);
    }

    const query = `
      SELECT 
        a.raw_ad_id,
        a.name as ad_name,
        a.extend_info,
        COALESCE(il.url, vl.url) as asset_url,
        il.url as image_url,
        vl.url as video_url,
        il.f_headline as headline,
        il.f_primary_text as primary_text,
        il.f_description as description,
        il.f_call_to_action as call_to_action,
        vl.cf_audio_text_content as audio_text_content,
        vl.cf_text_overlay_content as text_overlay_content,
        vl.cf_call_to_action_type as call_to_action_type,
        vl.cf_visual_description as visual_description,
        CASE 
          WHEN il.f_headline IS NOT NULL THEN 'Image'
          WHEN vl.cf_audio_text_content IS NOT NULL THEN 'Video'
          ELSE 'Unknown'
        END as media_format
      FROM t_ad a
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = a.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = a.raw_account_id AND vl.clip_sno = 1
      WHERE a.raw_ad_id = ANY($1)
    `;

    const result = await pool.query(query, [adIds]);
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching creative data:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get top ROAS ads for a cluster
 */
router.post('/top-roas-ads', async (req, res) => {
  try {
    const { adIds, limit = 3, metric = 'roas', dateRange, dateRangeType, startDate, endDate, adNameFilter } = req.body;
    
    console.log('🔍 Top ads request:', { adIds: adIds?.length, limit, metric, dateRange, dateRangeType, startDate, endDate, adNameFilter });
    
    if (!adIds || adIds.length === 0) {
      return res.json([]);
    }

    // Build date filter - support both custom and preset date ranges
    // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
    let dateFilter = '';
    if (dateRangeType === 'custom' && startDate && endDate) {
      dateFilter = `adp.date >= '${startDate}' AND adp.date <= '${endDate}'`;
    } else {
      const dateRangeDays = dateRange || 90;
      dateFilter = `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${dateRangeDays} days'`;
    }
    
    // Build ad name filter
    let adNameFilterClause = '';
    if (adNameFilter && adNameFilter.keywords && adNameFilter.keywords.length > 0) {
      const keywords = adNameFilter.keywords.filter(k => k && k.trim());
      if (keywords.length > 0) {
        const logic = adNameFilter.logic || 'AND';
        const mode = adNameFilter.mode || 'include';
        const keywordConditions = keywords.map(keyword => 
          `a.name ILIKE '%${keyword.trim().replace(/'/g, "''")}%'`
        );
        const joinOperator = logic === 'OR' ? ' OR ' : ' AND ';
        const combinedCondition = keywordConditions.join(joinOperator);
        adNameFilterClause = mode === 'exclude' 
          ? `AND NOT (${combinedCondition})`
          : `AND (${combinedCondition})`;
      }
    }
    
    console.log('🔍 Using date filter:', dateFilter);
    console.log('🔍 Using ad name filter:', adNameFilterClause || 'None');
    
    // For ad type modal, we want to show all ads from the card's ad_ids array
    // The card's ad_ids only includes ads with performance data (INNER JOIN), so all ads should have some data
    // But we need to be permissive to ensure all ads are shown, even if they have 0 impressions in the date range
    // Only filter for CPA metric which requires purchases
    const havingClause = metric === 'cpa'
      ? 'COALESCE(SUM(adp.purchases), 0) > 0'
      : '1=1'; // Show all ads (no filtering) to match the card's ad_ids array
    const orderByClause = metric === 'revenue' ? 'total_revenue' : 
                         metric === 'spend' ? 'total_spend' : 
                         metric === 'ctr' ? 'CASE WHEN COALESCE(SUM(adp.impressions), 0) > 0 THEN (COALESCE(SUM(adp.clicks), 0)::float / COALESCE(SUM(adp.impressions), 0)) * 100 ELSE 0 END' : 
                         metric === 'cpa' ? 'CASE WHEN COALESCE(SUM(adp.purchases), 0) > 0 THEN COALESCE(SUM(adp.spend), 0)::float / COALESCE(SUM(adp.purchases), 0) ELSE 999999 END' :
                         'roas';
    const orderDirection = metric === 'cpa' ? 'ASC' : 'DESC';

    const query = `
      SELECT 
        a.raw_ad_id,
        a.name as ad_name,
        a.asset_id,
        COALESCE(il.url, vl.url) as asset_url,
        COALESCE(SUM(adp.spend), 0) as total_spend,
        COALESCE(SUM(adp.impressions), 0) as total_impressions,
        COALESCE(SUM(adp.clicks), 0) as total_clicks,
        COALESCE(SUM(adp.purchases), 0) as total_purchases,
        COALESCE(SUM(adp.purchase_value), 0) as total_revenue,
        CASE 
          WHEN COALESCE(SUM(adp.spend), 0) > 0 THEN ROUND((COALESCE(SUM(adp.purchase_value), 0)::float / COALESCE(SUM(adp.spend), 0))::numeric, 2)
          ELSE 0 
        END as roas,
        CASE 
          WHEN COALESCE(SUM(adp.impressions), 0) > 0 THEN ROUND(((COALESCE(SUM(adp.clicks), 0)::float / COALESCE(SUM(adp.impressions), 0)) * 100)::numeric, 2)
          ELSE 0 
        END as ctr,
        CASE 
          WHEN COALESCE(SUM(adp.purchases), 0) > 0 THEN ROUND((COALESCE(SUM(adp.spend), 0)::float / COALESCE(SUM(adp.purchases), 0))::numeric, 2)
          ELSE 0 
        END as cpa,
        il.f_headline as headline,
        il.f_primary_text as primary_text,
        il.f_description as description,
        il.f_call_to_action as call_to_action,
        vl.cf_audio_text_content as audio_text_content,
        vl.cf_text_overlay_content as text_overlay_content,
        vl.cf_visual_description as visual_description,
        CASE 
          WHEN il.f_headline IS NOT NULL THEN 'Image'
          WHEN vl.cf_audio_text_content IS NOT NULL THEN 'Video'
          ELSE 'Unknown'
        END as media_format
      FROM t_ad a
      INNER JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = a.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1 AND vl.raw_account_id = a.raw_account_id
      WHERE a.raw_ad_id = ANY($1)
        AND adp.raw_account_id = a.raw_account_id
        AND ${dateFilter}
        ${adNameFilterClause}
      GROUP BY a.raw_ad_id, a.name, a.asset_id, il.url, vl.url, il.f_headline, il.f_primary_text, il.f_description, il.f_call_to_action, 
               vl.cf_audio_text_content, vl.cf_text_overlay_content, vl.cf_visual_description
      HAVING ${havingClause}
      ORDER BY ${orderByClause} ${orderDirection}
      LIMIT $2
    `;

    console.log('🔍 Executing query with params:', [adIds.length, limit]);
    console.log('🔍 Query:', query);
    
    const result = await pool.query(query, [adIds, limit]);
    console.log('🔍 Query result:', result.rows.length, 'rows');
    if (result.rows.length > 0) {
      console.log('🔍 First row sample:', {
        ad_name: result.rows[0].ad_name,
        total_revenue: result.rows[0].total_revenue,
        total_spend: result.rows[0].total_spend,
        roas: result.rows[0].roas,
        ctr: result.rows[0].ctr
      });
    }
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching top ROAS ads:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze copy content for clusters
 */
router.post('/analyze-copy', async (req, res) => {
  try {
    const { clusters, creativeData } = req.body;
    
    if (!clusters || clusters.length === 0) {
      return res.json([]);
    }

    const copyAnalyses = [];
    
    for (const cluster of clusters) {
      const clusterAds = creativeData.filter(ad => 
        cluster.ads.includes(ad.raw_ad_id)
      );
      
      if (clusterAds.length === 0) {
        continue;
      }

      const prompt = `
You are an expert copywriter and marketing analyst. I need you to analyze the copy content from the top-performing ads in this cluster to identify the best hooks, CTAs, and offers.

For each ad, I have:
- Ad name
- Creative fields (headline, primary_text, description, call_to_action, audio_text_content, text_overlay_content, visual_description)

Please analyze these creative fields and identify:
1. TOP HOOKS - The opening lines that grab attention
2. TOP CTAs - Call-to-action phrases that drive action
3. TOP OFFERS - Promotional offers and value propositions

Return your analysis as a JSON object with this structure:
{
  "cluster_name": "Cluster Name",
  "top_hooks": [
    {
      "hook": "The actual hook text",
      "frequency": 3,
      "effectiveness": "High/Medium/Low",
      "description": "Why this hook works"
    }
  ],
  "top_ctas": [
    {
      "cta": "The actual CTA text",
      "frequency": 2,
      "effectiveness": "High/Medium/Low",
      "description": "Why this CTA works"
    }
  ],
  "top_offers": [
    {
      "offer": "The actual offer text",
      "frequency": 4,
      "effectiveness": "High/Medium/Low",
      "description": "Why this offer works"
    }
  ],
  "copy_insights": [
    "Key insight about copy patterns",
    "Another insight about messaging"
  ]
}

Here are the creative fields to analyze:

${JSON.stringify(clusterAds.map(ad => ({
  ad_name: ad.ad_name,
  headline: ad.headline,
  primary_text: ad.primary_text,
  description: ad.description,
  call_to_action: ad.call_to_action,
  audio_text_content: ad.audio_text_content,
  text_overlay_content: ad.text_overlay_content,
  visual_description: ad.visual_description
})), null, 2)}
`;

      try {
        const response = await anthropic.messages.create({
          model: "claude-sonnet-4-5-20250929",
          max_tokens: 20000,
          temperature: 0.1,
          messages: [{
            role: "user",
            content: prompt
          }]
        });

        const content = response.content[0].text;
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        
        if (jsonMatch) {
          const copyAnalysis = JSON.parse(jsonMatch[0]);
          copyAnalyses.push(copyAnalysis);
        }
      } catch (error) {
        console.error(`Error analyzing copy for cluster ${cluster.name}:`, error);
      }
    }
    
    res.json(copyAnalyses);
  } catch (error) {
    console.error('Error analyzing copy content:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
