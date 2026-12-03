#!/usr/bin/env node
/**
 * Copy Analysis by Cluster
 * 
 * Analyzes copy messages from top ROAS ads in each cluster to identify
 * best hooks, CTAs, and offers for strategic copy optimization.
 */

const { Pool } = require('pg');
const { Anthropic } = require('@anthropic-ai/sdk');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

class CopyAnalysisByCluster {
  constructor() {
    this.clusters = [];
  }

  async getTopROASAdsByCluster(accountId) {
    console.log(`🔍 Fetching top ROAS ads for copy analysis...`);
    
    const query = `
      WITH url_extraction AS (
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          extend_info::text as extend_info_text,
          regexp_matches(extend_info::text, 'https?://[^\\s"''<>]+', 'g') as extracted_urls,
          COALESCE(SUM(adp.spend), 0) as total_spend,
          COALESCE(SUM(adp.impressions), 0) as total_impressions,
          COALESCE(SUM(adp.clicks), 0) as total_clicks,
          COALESCE(SUM(adp.purchases), 0) as total_purchases,
          COALESCE(SUM(adp.purchase_value), 0) as total_revenue
        FROM t_ad a
        LEFT JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
        WHERE a.raw_account_id = $1
        AND extend_info::text ILIKE '%http%'
        AND adp.date >= CURRENT_DATE - INTERVAL '90 days'
        GROUP BY a.raw_ad_id, a.name, a.extend_info
        HAVING COALESCE(SUM(adp.spend), 0) > 0
        ORDER BY COALESCE(SUM(adp.purchase_value), 0) / NULLIF(COALESCE(SUM(adp.spend), 0), 0) DESC
      ),
      url_flattening AS (
        SELECT 
          raw_ad_id,
          ad_name,
          total_spend,
          total_impressions,
          total_clicks,
          total_purchases,
          total_revenue,
          unnest(extracted_urls) as url
        FROM url_extraction
        WHERE extracted_urls IS NOT NULL
      ),
      url_cleaning AS (
        SELECT 
          raw_ad_id,
          ad_name,
          total_spend,
          total_impressions,
          total_clicks,
          total_purchases,
          total_revenue,
          CASE 
            WHEN url ILIKE '%/collections/%' THEN 'Collection'
            WHEN url ILIKE '%/products/%' THEN 'Product'
            WHEN url ILIKE '%/pages/%' THEN 'Landing'
            WHEN url ~ '^https?://[^/]+/?$' OR url ~ '^https?://[^/]+/\s*$' THEN 'Homepage'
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
      SELECT 
        raw_ad_id,
        ad_name,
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
      AND clean_url IS NOT NULL
      ORDER BY roas DESC;
    `;
    
    const result = await pool.query(query, [accountId]);
    return result.rows;
  }

  async getCopyMessages(adIds) {
    console.log(`📝 Fetching copy messages for ${adIds.length} ads...`);
    
    const query = `
      SELECT 
        a.raw_ad_id,
        a.name as ad_name,
        extend_info::text as extend_info_text
      FROM t_ad a
      WHERE a.raw_ad_id = ANY($1)
      AND extend_info IS NOT NULL
      AND extend_info::text != '';
    `;
    
    const result = await pool.query(query, [adIds]);
    return result.rows;
  }

  async clusterAds(adData) {
    console.log(`🤖 Clustering ads for copy analysis...`);
    
    // Group ads by patterns for clustering
    const patternGroups = this.groupAdsByPatterns(adData);
    
    const prompt = `
You are an expert marketing analyst. I need you to cluster these ads based on their characteristics for copy analysis.

For each ad, I have:
- Ad name (campaign/creative name)
- Landing page URL and type
- Performance metrics (spend, ROAS, conversion rate, impressions, clicks)

Please analyze these ads and group them into 6-8 meaningful clusters based on:
1. Campaign themes/names (e.g., seasonal campaigns, product launches, sales, etc.)
2. URL types and landing page patterns
3. Performance value (high/medium/low spend, ROAS)
4. Target audience or product categories

Return your analysis as a JSON object with this structure:
{
  "clusters": [
    {
      "name": "Cluster Name",
      "description": "Brief description of what this cluster represents",
      "characteristics": ["key characteristic 1", "key characteristic 2"],
      "ad_ids": ["raw_ad_id_1", "raw_ad_id_2", ...],
      "avg_spend": 1234.56,
      "avg_roas": 2.34,
      "url_types": ["Collection", "Product"],
      "common_themes": ["theme1", "theme2"]
    }
  ]
}

Here are the ads to analyze:

${JSON.stringify(adData.slice(0, 100), null, 2)}
`;

    try {
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 4000,
        temperature: 0.3,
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
      
      const clusterData = JSON.parse(jsonMatch[0]);
      return clusterData;
      
    } catch (error) {
      console.error('❌ Error clustering ads:', error);
      throw error;
    }
  }

  groupAdsByPatterns(adData) {
    // Dynamic pattern discovery based on ad names
    const patterns = this.discoverPatterns(adData);
    
    adData.forEach(ad => {
      let matched = false;
      for (const [patternName, patternData] of Object.entries(patterns)) {
        if (patternName !== 'Other' && patternData.pattern.test(ad.ad_name)) {
          patternData.ads.push(ad);
          matched = true;
          break;
        }
      }
      if (!matched) {
        patterns['Other'].ads.push(ad);
      }
    });

    return Object.entries(patterns)
      .filter(([name, data]) => data.ads.length > 0)
      .map(([name, data]) => ({
        name,
        ads: data.ads,
        count: data.ads.length,
        avg_roas: data.ads.reduce((sum, ad) => sum + ad.roas, 0) / data.ads.length,
        avg_spend: data.ads.reduce((sum, ad) => sum + ad.total_spend, 0) / data.ads.length
      }));
  }

  discoverPatterns(adData) {
    // Extract common patterns from ad names dynamically
    const patterns = {
      'Sale Campaigns': { pattern: /SALE|CLEARANCE|DISCOUNT|PROMO/i, ads: [] },
      'Seasonal Campaigns': { pattern: /SUMMER|WINTER|FALL|SPRING|HOLIDAY|CHRISTMAS|HALLOWEEN|VALENTINE/i, ads: [] },
      'Product Launches': { pattern: /NEW|LAUNCH|INTRODUCING|DEBUT/i, ads: [] },
      'Limited Edition': { pattern: /LIMITED|EXCLUSIVE|SPECIAL|DROP/i, ads: [] },
      'Brand Collaborations': { pattern: /COLLAB|PARTNERSHIP|X|COLLECTION/i, ads: [] },
      'Performance Focus': { pattern: /PERFORMANCE|PRO|ADVANCED|PREMIUM/i, ads: [] },
      'Other': { pattern: /.*/, ads: [] }
    };
    
    return patterns;
  }

  async analyzeCopyForCluster(cluster, copyMessages) {
    console.log(`\n🔍 Analyzing copy for cluster: ${cluster.name}`);
    
    // Get top 10 ROAS ads from this cluster
    const clusterAds = copyMessages.filter(msg => 
      cluster.ad_ids.includes(msg.raw_ad_id)
    );
    
    if (clusterAds.length === 0) {
      console.log(`   No copy messages found for cluster ${cluster.name}`);
      return null;
    }

    // Sort by ROAS and take top 10
    const topAds = clusterAds
      .sort((a, b) => {
        const aAd = cluster.ad_ids.indexOf(a.raw_ad_id);
        const bAd = cluster.ad_ids.indexOf(b.raw_ad_id);
        return aAd - bAd; // Already sorted by ROAS in original query
      })
      .slice(0, 10);

    console.log(`   Analyzing copy from ${topAds.length} top ROAS ads`);

    const prompt = `
You are an expert copywriter and marketing analyst. I need you to analyze the copy messages from the top-performing ads in this cluster to identify the best hooks, CTAs, and offers.

For each ad, I have:
- Ad name
- Copy message (from extend_info field)

Please analyze these copy messages and identify:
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

Here are the copy messages to analyze:

${JSON.stringify(topAds.map(ad => ({
  ad_name: ad.ad_name,
  copy_message: ad.extend_info_text
})), null, 2)}
`;

    try {
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 3000,
        temperature: 0.3,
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
      
      const copyAnalysis = JSON.parse(jsonMatch[0]);
      return copyAnalysis;
      
    } catch (error) {
      console.error(`❌ Error analyzing copy for cluster ${cluster.name}:`, error);
      return null;
    }
  }

  displayCopyAnalysis(copyAnalyses) {
    console.log('\n📝 COPY ANALYSIS BY CLUSTER');
    console.log('=' * 80);
    
    copyAnalyses.forEach((analysis, index) => {
      if (!analysis) return;
      
      console.log(`\n🎯 Cluster ${index + 1}: ${analysis.cluster_name}`);
      console.log('=' * 60);
      
      // Top Hooks
      console.log('\n🎣 TOP HOOKS:');
      analysis.top_hooks.forEach((hook, i) => {
        console.log(`   ${i + 1}. "${hook.hook}"`);
        console.log(`      Frequency: ${hook.frequency} | Effectiveness: ${hook.effectiveness}`);
        console.log(`      ${hook.description}`);
        console.log('');
      });
      
      // Top CTAs
      console.log('\n📢 TOP CTAs:');
      analysis.top_ctas.forEach((cta, i) => {
        console.log(`   ${i + 1}. "${cta.cta}"`);
        console.log(`      Frequency: ${cta.frequency} | Effectiveness: ${cta.effectiveness}`);
        console.log(`      ${cta.description}`);
        console.log('');
      });
      
      // Top Offers
      console.log('\n🎁 TOP OFFERS:');
      analysis.top_offers.forEach((offer, i) => {
        console.log(`   ${i + 1}. "${offer.offer}"`);
        console.log(`      Frequency: ${offer.frequency} | Effectiveness: ${offer.effectiveness}`);
        console.log(`      ${offer.description}`);
        console.log('');
      });
      
      // Copy Insights
      console.log('\n💡 COPY INSIGHTS:');
      analysis.copy_insights.forEach((insight, i) => {
        console.log(`   ${i + 1}. ${insight}`);
      });
    });
  }

  async run(accountId) {
    try {
      console.log('🚀 Starting Copy Analysis by Cluster...\n');
      
      // Get top ROAS ads
      const adData = await this.getTopROASAdsByCluster(accountId);
      console.log(`✅ Retrieved ${adData.length} ads with performance data\n`);
      
      if (adData.length === 0) {
        console.log('❌ No ads found with performance data');
        return;
      }
      
      // Cluster ads
      const clusterData = await this.clusterAds(adData);
      console.log(`✅ Created ${clusterData.clusters.length} clusters\n`);
      
      // Get copy messages for all ads
      const allAdIds = adData.map(ad => ad.raw_ad_id);
      const copyMessages = await this.getCopyMessages(allAdIds);
      console.log(`✅ Retrieved copy messages for ${copyMessages.length} ads\n`);
      
      // Analyze copy for each cluster
      const copyAnalyses = [];
      for (const cluster of clusterData.clusters) {
        const analysis = await this.analyzeCopyForCluster(cluster, copyMessages);
        copyAnalyses.push(analysis);
      }
      
      // Display results
      this.displayCopyAnalysis(copyAnalyses);
      
      console.log('\n✅ Copy analysis by cluster completed successfully!');
      
    } catch (error) {
      console.error('❌ Error in copy analysis:', error);
    } finally {
      await pool.end();
    }
  }
}

// Main execution
const accountId = process.argv[2] || 'act_1000000000000005';

const analyzer = new CopyAnalysisByCluster();
analyzer.run(accountId);

