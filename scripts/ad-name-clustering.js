#!/usr/bin/env node
/**
 * Ad Name Clustering - Pure ad name based clustering without URL filtering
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

class AdNameClustering {
  constructor() {
    this.clusters = [];
  }

  extractLandingPageUrl(extendInfo) {
    if (!extendInfo) return null;
    
    try {
      const data = JSON.parse(extendInfo);
      
      // Handle array format (carousel video ads)
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item.link_url) {
            return item.link_url;
          }
        }
      }
      
      // Handle object format
      if (typeof data === 'object' && data.link_url) {
        return data.link_url;
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }

  async getAdData(accountId) {
    console.log(`🔍 Getting ad data for account: ${accountId}`);
    
    const query = `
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
      LEFT JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
      WHERE a.raw_account_id = $1
      AND adp.date >= CURRENT_DATE - INTERVAL '90 days'
      GROUP BY a.raw_ad_id, a.name, a.extend_info
      HAVING COALESCE(SUM(adp.spend), 0) > 0
      ORDER BY COALESCE(SUM(adp.purchase_value), 0) / NULLIF(COALESCE(SUM(adp.spend), 0), 0) DESC;
    `;
    
    const result = await pool.query(query, [accountId]);
    return result.rows.map(row => ({
      ...row,
      roas: row.total_spend > 0 ? row.total_revenue / row.total_spend : 0,
      conversion_rate: row.total_clicks > 0 ? (row.total_purchases / row.total_clicks) * 100 : 0
    }));
  }

  async discoverPatterns(adData) {
    console.log(`🔍 Discovering patterns from ${adData.length} ads...`);
    
    // Get sample of ad names for pattern discovery (use top performers for better patterns)
    const sampleSize = Math.min(200, adData.length);
    const sampleAds = adData
      .sort((a, b) => parseFloat(b.roas) - parseFloat(a.roas))
      .slice(0, sampleSize)
      .map(ad => ({
        ad_name: ad.ad_name,
        roas: ad.roas,
        spend: ad.total_spend
      }));
    
    const prompt = `
You are an expert marketing analyst. I need you to analyze these ad names and discover the actual naming patterns used in this campaign.

Look at these ad names and identify:
1. Common prefixes and suffixes
2. Campaign themes and categories
3. Target audience indicators
4. Creative format indicators
5. Product categories
6. Seasonal or promotional indicators
7. Any other recurring patterns

Based on your analysis, create 6-8 meaningful clusters that group similar ad naming patterns together. Focus on patterns that are actually present in the data, not assumptions.

Return your analysis as a JSON object with this structure:
{
  "clusters": [
    {
      "name": "Cluster Name",
      "description": "Brief description of the naming pattern",
      "characteristics": ["key characteristic 1", "key characteristic 2"],
      "pattern_regex": "regex pattern to match ad names",
      "sample_names": ["example ad name 1", "example ad name 2"],
      "common_themes": ["theme1", "theme2"]
    }
  ]
}

Here are the sample ad names to analyze:

${JSON.stringify(sampleAds, null, 2)}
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
      
      const clusterData = JSON.parse(jsonMatch[0]);
      return clusterData;
      
    } catch (error) {
      console.error('❌ Error discovering patterns:', error);
      throw error;
    }
  }

  async clusterAdsByPatterns(adData, discoveredClusters) {
    console.log(`🤖 Clustering ${adData.length} ads using discovered patterns...`);
    
    const clusters = discoveredClusters.clusters.map(cluster => ({
      ...cluster,
      ads: [],
      total_spend: 0,
      total_roas: 0,
      count: 0
    }));

    // Add an "Other" cluster for unmatched ads
    clusters.push({
      name: "Other",
      description: "Ads that don't match any specific pattern",
      characteristics: ["Unmatched patterns"],
      pattern_regex: ".*",
      sample_names: [],
      common_themes: [],
      ads: [],
      total_spend: 0,
      total_roas: 0,
      count: 0
    });

    adData.forEach(ad => {
      let matched = false;
      
      for (const cluster of clusters) {
        if (cluster.name === "Other") continue;
        
        try {
          const regex = new RegExp(cluster.pattern_regex, 'i');
          if (regex.test(ad.ad_name)) {
            cluster.ads.push(ad);
            cluster.total_spend += parseFloat(ad.total_spend);
            cluster.total_roas += parseFloat(ad.roas);
            cluster.count += 1;
            matched = true;
            break;
          }
        } catch (e) {
          console.warn(`Invalid regex pattern for cluster ${cluster.name}: ${cluster.pattern_regex}`);
        }
      }
      
      if (!matched) {
        clusters.find(c => c.name === "Other").ads.push(ad);
        clusters.find(c => c.name === "Other").total_spend += parseFloat(ad.total_spend);
        clusters.find(c => c.name === "Other").total_roas += parseFloat(ad.roas);
        clusters.find(c => c.name === "Other").count += 1;
      }
    });

    // Filter out empty clusters and calculate averages
    const finalClusters = clusters
      .filter(cluster => cluster.count > 0)
      .map(cluster => ({
        ...cluster,
        avg_roas: cluster.count > 0 ? cluster.total_roas / cluster.count : 0,
        avg_spend: cluster.count > 0 ? cluster.total_spend / cluster.count : 0
      }));

    console.log(`✅ Created ${finalClusters.length} clusters:`);
    finalClusters.forEach(cluster => {
      console.log(`   ${cluster.name}: ${cluster.count} ads (avg ROAS: ${cluster.avg_roas.toFixed(2)})`);
    });

    return finalClusters;
  }

  async getTopROASAdsForCluster(cluster) {
    console.log(`\n🎯 Getting top ROAS ads for cluster: ${cluster.name}`);
    
    // Get top 3 ROAS ads from this cluster
    const topAds = cluster.ads
      .sort((a, b) => parseFloat(b.roas) - parseFloat(a.roas))
      .slice(0, 3);
    
    console.log(`   Found ${topAds.length} top ROAS ads (ROAS: ${topAds.map(ad => ad.roas.toFixed(2)).join(', ')})`);
    
    return topAds;
  }

  async getCreativeData(adIds) {
    console.log(`📝 Fetching creative data for ${adIds.length} ads...`);
    
    const query = `
      SELECT 
        a.raw_ad_id,
        a.name as ad_name,
        -- Get creative data from image and video labelings
        il.f_headline as image_headline,
        il.f_primary_text as image_primary_text,
        il.f_description as image_description,
        il.f_call_to_action as image_cta,
        -- Get video creative data for all clips
        vl.cf_audio_text_content as video_audio_text,
        vl.cf_text_overlay_content as video_text_overlay,
        vl.cf_visual_description as video_visual_description,
        vl.cf_call_to_action_type as video_cta_type,
        vl.clip_sno,
        -- Also get extend_info for additional context
        a.extend_info::text as extend_info_text
      FROM t_ad a
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = a.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = a.raw_account_id
      WHERE a.raw_ad_id = ANY($1)
      ORDER BY a.raw_ad_id, vl.clip_sno;
    `;
    
    const result = await pool.query(query, [adIds]);
    
    // Group by ad_id and process video clips
    const processedData = {};
    result.rows.forEach(row => {
      if (!processedData[row.raw_ad_id]) {
        processedData[row.raw_ad_id] = {
          raw_ad_id: row.raw_ad_id,
          ad_name: row.ad_name,
          image_headline: row.image_headline,
          image_primary_text: row.image_primary_text,
          image_description: row.image_description,
          image_cta: row.image_cta,
          extend_info_text: row.extend_info_text,
          video_clips: []
        };
      }
      
      if (row.clip_sno && row.video_audio_text) {
        processedData[row.raw_ad_id].video_clips.push({
          clip_sno: row.clip_sno,
          audio_text: row.video_audio_text,
          text_overlay: row.video_text_overlay,
          visual_description: row.video_visual_description,
          cta_type: row.video_cta_type
        });
      }
    });
    
    // Process video clips to extract hook and CTA
    Object.values(processedData).forEach(ad => {
      if (ad.video_clips.length > 0) {
        // Sort clips by clip_sno
        ad.video_clips.sort((a, b) => a.clip_sno - b.clip_sno);
        
        // Extract hook from first clip
        const firstClip = ad.video_clips[0];
        ad.video_hook_audio = firstClip.audio_text;
        ad.video_hook_overlay = firstClip.text_overlay;
        
        // Extract CTA from last clip
        const lastClip = ad.video_clips[ad.video_clips.length - 1];
        ad.video_cta_audio = lastClip.audio_text;
        ad.video_cta_overlay = lastClip.text_overlay;
        ad.video_cta_type = lastClip.cta_type;
        
        // Get all visual descriptions
        ad.video_visual_descriptions = ad.video_clips.map(clip => clip.visual_description).filter(desc => desc);
      }
    });
    
    return Object.values(processedData);
  }

  displayClusterCreativeData(cluster, topAds, creativeData) {
    console.log(`\n🎯 CLUSTER: ${cluster.name}`);
    console.log(`Description: ${cluster.description}`);
    console.log(`Characteristics: ${cluster.characteristics ? cluster.characteristics.join(', ') : 'N/A'}`);
    console.log(`Total Ads: ${cluster.count} | Avg ROAS: ${cluster.avg_roas.toFixed(2)}`);
    console.log('='.repeat(80));
    
    if (topAds.length === 0) {
      console.log('   No ads found in this cluster');
      return;
    }

    // Filter ads to only show those with creative data
    const adsWithCreativeData = topAds.filter(ad => {
      const adCreative = creativeData.find(creative => creative.raw_ad_id === ad.raw_ad_id);
      if (!adCreative) return false;
      
      // Check if has any creative data
      const hasImageCreative = adCreative.image_headline || adCreative.image_primary_text || 
                              adCreative.image_description || adCreative.image_cta;
      const hasVideoCreative = adCreative.video_hook_audio || adCreative.video_hook_overlay || 
                              adCreative.video_cta_audio || adCreative.video_cta_overlay ||
                              (adCreative.video_visual_descriptions && adCreative.video_visual_descriptions.length > 0);
      
      return hasImageCreative || hasVideoCreative;
    });

    if (adsWithCreativeData.length === 0) {
      console.log('   No ads with creative data found in this cluster');
      return;
    }

    console.log(`   Showing ${adsWithCreativeData.length} ads with creative data:`);

    adsWithCreativeData.forEach((ad, index) => {
      console.log(`\n📊 TOP ${index + 1} AD (ROAS: ${ad.roas.toFixed(2)})`);
      console.log(`   Ad Name: ${ad.ad_name}`);
      console.log(`   Spend: $${parseFloat(ad.total_spend).toFixed(2)}`);
      console.log(`   Impressions: ${parseInt(ad.total_impressions).toLocaleString()}`);
      console.log(`   Clicks: ${parseInt(ad.total_clicks).toLocaleString()}`);
      console.log(`   Conversions: ${parseInt(ad.total_purchases).toLocaleString()}`);
      console.log(`   Revenue: $${parseFloat(ad.total_revenue).toFixed(2)}`);
      
      // Extract and display landing page URL
      const landingPageUrl = this.extractLandingPageUrl(ad.extend_info);
      if (landingPageUrl) {
        console.log(`   🌐 Landing Page: ${landingPageUrl}`);
      } else {
        console.log(`   🌐 Landing Page: Not found in extend_info`);
      }
      
      // Find creative data for this ad
      const adCreative = creativeData.find(creative => creative.raw_ad_id === ad.raw_ad_id);
      
      if (adCreative) {
        console.log(`\n📝 CREATIVE COPY DATA:`);
        
        // Image creative fields
        if (adCreative.image_headline || adCreative.image_primary_text || adCreative.image_description || adCreative.image_cta) {
          console.log(`   🖼️ IMAGE CREATIVE:`);
          if (adCreative.image_headline) console.log(`      Headline: ${adCreative.image_headline}`);
          if (adCreative.image_primary_text) console.log(`      Primary Text: ${adCreative.image_primary_text}`);
          if (adCreative.image_description) console.log(`      Description: ${adCreative.image_description}`);
          if (adCreative.image_cta) console.log(`      CTA: ${adCreative.image_cta}`);
        }
        
        // Video creative fields
        if (adCreative.video_hook_audio || adCreative.video_hook_overlay || adCreative.video_cta_audio || adCreative.video_cta_overlay) {
          console.log(`   🎥 VIDEO CREATIVE:`);
          
          // Show hook from first clip
          if (adCreative.video_hook_audio || adCreative.video_hook_overlay) {
            console.log(`      🎣 HOOK (First Clip):`);
            if (adCreative.video_hook_audio) console.log(`         Audio: ${adCreative.video_hook_audio}`);
            if (adCreative.video_hook_overlay) console.log(`         Text Overlay: ${adCreative.video_hook_overlay}`);
          }
          
          // Show CTA from last clip
          if (adCreative.video_cta_audio || adCreative.video_cta_overlay || adCreative.video_cta_type) {
            console.log(`      📢 CTA (Last Clip):`);
            if (adCreative.video_cta_audio) console.log(`         Audio: ${adCreative.video_cta_audio}`);
            if (adCreative.video_cta_overlay) console.log(`         Text Overlay: ${adCreative.video_cta_overlay}`);
            if (adCreative.video_cta_type) console.log(`         CTA Type: ${adCreative.video_cta_type}`);
          }
          
          // Show visual descriptions from all clips
          if (adCreative.video_visual_descriptions && adCreative.video_visual_descriptions.length > 0) {
            console.log(`      🎬 VISUAL DESCRIPTIONS:`);
            adCreative.video_visual_descriptions.forEach((desc, i) => {
              console.log(`         Clip ${i + 1}: ${desc}`);
            });
          }
        }
      }
    });
  }

  async run(accountId) {
    try {
      console.log('🚀 Starting Ad Name Clustering...\n');
      
      // Get ad data
      const adData = await this.getAdData(accountId);
      console.log(`✅ Retrieved ${adData.length} ads with performance data\n`);
      
      if (adData.length === 0) {
        console.log('❌ No ads found with performance data');
        return;
      }
      
      // Discover patterns dynamically
      const discoveredClusters = await this.discoverPatterns(adData);
      console.log(`✅ Discovered ${discoveredClusters.clusters.length} pattern clusters\n`);
      
      // Cluster ads using discovered patterns
      const clusters = await this.clusterAdsByPatterns(adData, discoveredClusters);
      
      // Get creative data for all ads
      const allAdIds = adData.map(ad => ad.raw_ad_id);
      const creativeData = await this.getCreativeData(allAdIds);
      console.log(`✅ Retrieved creative data for ${creativeData.length} ads\n`);
      
      // Display top ads for each cluster
      for (const cluster of clusters) {
        const topAds = await this.getTopROASAdsForCluster(cluster);
        this.displayClusterCreativeData(cluster, topAds, creativeData);
      }
      
      console.log('\n✅ Ad name clustering completed successfully!');
      
    } catch (error) {
      console.error('❌ Error in ad name clustering:', error);
    } finally {
      await pool.end();
    }
  }
}

// Main execution
const accountId = process.argv[2];

if (!accountId) {
  console.error('❌ Please provide an account ID as the first argument');
  console.error('Usage: node scripts/ad-name-clustering.js <account_id>');
  process.exit(1);
}

const clusterer = new AdNameClustering();
clusterer.run(accountId);
