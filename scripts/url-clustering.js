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

class URLClustering {
  constructor() {
    this.clusters = [];
  }

  extractURLs(extendInfo) {
    if (!extendInfo) return [];
    
    try {
      // Handle both string and object formats
      let data;
      if (typeof extendInfo === 'string') {
        data = JSON.parse(extendInfo);
      } else {
        data = extendInfo;
      }
      
      const urls = [];
      
      // Handle array format (carousel video ads and image ads)
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item.link_url) {
            urls.push(item.link_url);
          }
        }
      }
      
      // Handle object format (single image ads)
      if (typeof data === 'object' && !Array.isArray(data) && data.link_url) {
        urls.push(data.link_url);
      }
      
      return urls;
    } catch (error) {
      return [];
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
    console.log(`✅ Retrieved ${result.rows.length} ads with performance data`);
    
    return result.rows.map(row => ({
      ...row,
      roas: row.total_spend > 0 ? row.total_revenue / row.total_spend : 0,
      conversion_rate: row.total_clicks > 0 ? (row.total_purchases / row.total_clicks) * 100 : 0,
      urls: this.extractURLs(row.extend_info)
    }));
  }

  async discoverURLPatterns(adData) {
    console.log(`🔍 Discovering URL patterns from ${adData.length} ads...`);
    
    // Filter ads that have URLs
    const adsWithUrls = adData.filter(ad => ad.urls.length > 0);
    console.log(`📊 Found ${adsWithUrls.length} ads with URLs out of ${adData.length} total ads`);
    
    if (adsWithUrls.length === 0) {
      console.log('⚠️  No ads with URLs found, using default patterns');
      return this.getDefaultURLPatterns();
    }
    
    // Get all unique URLs
    const allUrls = new Set();
    adsWithUrls.forEach(ad => {
      ad.urls.forEach(url => allUrls.add(url));
    });
    
    const uniqueUrls = Array.from(allUrls);
    console.log(`📊 Found ${uniqueUrls.length} unique URLs`);
    
    // Use all URLs for pattern discovery (no sampling)
    const prompt = `Analyze these e-commerce URLs and identify common patterns for clustering. Group them into meaningful clusters based on URL structure, product categories, collection types, and marketing purposes.

URLs to analyze:
${uniqueUrls.map((url, i) => `${i + 1}. ${url}`).join('\n')}

Please identify 4-8 distinct URL pattern clusters based on the actual data. For each cluster, provide:
1. Cluster name (descriptive and specific to the data)
2. Description (what this cluster represents)
3. Characteristics (key patterns that define this cluster)
4. Example URLs from the list

Analyze the URLs and group them by:
- URL structure patterns (/collections/, /products/, etc.)
- Product categories and themes
- Campaign types (sales, promotions, seasonal)
- Brand collaborations
- Target audiences
- Any other meaningful patterns you discover

Respond in JSON format:
{
  "clusters": [
    {
      "name": "Cluster Name",
      "description": "What this cluster represents",
      "characteristics": ["pattern1", "pattern2", "pattern3"],
      "example_urls": ["url1", "url2", "url3"]
    }
  ]
}`;

    try {
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 3000,
        messages: [{ role: "user", content: prompt }]
      });
      
      const content = response.content[0].text;
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      
      if (jsonMatch) {
        const patterns = JSON.parse(jsonMatch[0]);
        console.log(`✅ Discovered ${patterns.clusters.length} URL pattern clusters`);
        return patterns.clusters;
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (error) {
      console.log('⚠️  Using mock LLM patterns (API key not available)');
      return this.getMockLLMPatterns(uniqueUrls);
    }
  }

  getMockLLMPatterns(uniqueUrls) {
    // Analyze URLs to create intelligent patterns (simulating LLM analysis)
    const patterns = [];
    
    // Generic URL pattern analysis
    const collectionUrls = uniqueUrls.filter(url => url.includes('/collections/'));
    const productUrls = uniqueUrls.filter(url => url.includes('/products/'));
    const saleUrls = uniqueUrls.filter(url => url.includes('sale') || url.includes('clearance') || url.includes('discount') || url.includes('promo'));
    const socialUrls = uniqueUrls.filter(url => url.includes('fb.me/') || url.includes('instagram.com') || url.includes('facebook.com') || url.includes('twitter.com'));
    const categoryUrls = uniqueUrls.filter(url => url.includes('/category/') || url.includes('/categories/'));
    const brandUrls = uniqueUrls.filter(url => {
      // Look for brand-specific patterns (not hardcoded to specific brands)
      const urlLower = url.toLowerCase();
      return urlLower.includes('brand') || urlLower.includes('collaboration') || 
             urlLower.includes('licensed') || urlLower.includes('partnership');
    });
    
    if (collectionUrls.length > 0) {
      patterns.push({
        name: "Collection Pages",
        description: "Product category and collection pages",
        characteristics: ["/collections/", "category pages", "themed collections"],
        example_urls: collectionUrls.slice(0, 3)
      });
    }
    
    if (saleUrls.length > 0) {
      patterns.push({
        name: "Sale & Clearance Pages",
        description: "Promotional and sale-specific pages",
        characteristics: ["sale", "clearance", "promotional", "discount"],
        example_urls: saleUrls.slice(0, 3)
      });
    }
    
    if (brandUrls.length > 0) {
      patterns.push({
        name: "Brand Collaboration Pages",
        description: "Brand collaboration and licensed collections",
        characteristics: ["brand", "collaboration", "licensed", "partnership"],
        example_urls: brandUrls.slice(0, 3)
      });
    }
    
    if (categoryUrls.length > 0) {
      patterns.push({
        name: "Category Pages",
        description: "Product category landing pages",
        characteristics: ["/category/", "/categories/", "category filters"],
        example_urls: categoryUrls.slice(0, 3)
      });
    }
    
    if (productUrls.length > 0) {
      patterns.push({
        name: "Product Pages",
        description: "Individual product detail pages",
        characteristics: ["/products/", "specific products", "product details"],
        example_urls: productUrls.slice(0, 3)
      });
    }
    
    if (socialUrls.length > 0) {
      patterns.push({
        name: "Social Media Pages",
        description: "Social media and external platform links",
        characteristics: ["fb.me/", "instagram.com", "social media", "external platforms"],
        example_urls: socialUrls.slice(0, 3)
      });
    }
    
    // Add "Other" for any remaining URLs
    const categorizedUrls = [...collectionUrls, ...productUrls, ...saleUrls, ...brandUrls, ...categoryUrls, ...socialUrls];
    const otherUrls = uniqueUrls.filter(url => !categorizedUrls.includes(url));
    
    if (otherUrls.length > 0) {
      patterns.push({
        name: "Other",
        description: "URLs that don't match specific patterns",
        characteristics: ["unmatched patterns", "unique URLs"],
        example_urls: otherUrls.slice(0, 3)
      });
    }
    
    return patterns;
  }

  getDefaultURLPatterns() {
    // Fallback patterns when LLM is not available
    return [
      {
        name: "Collection Pages",
        description: "Product category and collection pages",
        characteristics: ["/collections/"],
        example_urls: []
      },
      {
        name: "Product Pages", 
        description: "Individual product detail pages",
        characteristics: ["/products/"],
        example_urls: []
      },
      {
        name: "Other",
        description: "URLs that don't match specific patterns",
        characteristics: ["unmatched patterns"],
        example_urls: []
      }
    ];
  }

  async classifyURLWithLLM(url, patterns) {
    if (!url) return "Other";
    
    // Use LLM to classify the URL based on discovered patterns
    const prompt = `Classify this URL into one of the following clusters based on the patterns:

URL: ${url}

Available clusters:
${patterns.map(p => `- ${p.name}: ${p.description} (Characteristics: ${p.characteristics.join(', ')})`).join('\n')}

Respond with only the cluster name that best matches this URL.`;

    try {
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 100,
        messages: [{ role: "user", content: prompt }]
      });
      
      const clusterName = response.content[0].text.trim();
      
      // Verify the cluster name exists in our patterns
      const validCluster = patterns.find(p => p.name === clusterName);
      return validCluster ? clusterName : "Other";
    } catch (error) {
      // Fallback to simple pattern matching
      return this.classifyURLSimple(url, patterns);
    }
  }

  classifyURLSimple(url, patterns) {
    if (!url) return "Other";
    
    const urlLower = url.toLowerCase();
    
    for (const pattern of patterns) {
      const matches = pattern.characteristics.some(char => {
        if (char.includes('/')) {
          return urlLower.includes(char.toLowerCase());
        }
        return urlLower.includes(char.toLowerCase());
      });
      
      if (matches) {
        return pattern.name;
      }
    }
    
    return "Other";
  }

  async clusterAdsByURL(adData, patterns) {
    // Filter to only ads with URLs
    const adsWithUrls = adData.filter(ad => ad.urls.length > 0);
    console.log(`🤖 Clustering ${adsWithUrls.length} ads with URLs using LLM-based classification...`);
    
    if (adsWithUrls.length === 0) {
      console.log('⚠️  No ads with URLs to cluster');
      return [];
    }
    
    // Get all unique URLs and classify them once
    const allUrls = new Set();
    adsWithUrls.forEach(ad => {
      ad.urls.forEach(url => allUrls.add(url));
    });
    
    const uniqueUrls = Array.from(allUrls);
    console.log(`   Classifying ${uniqueUrls.length} unique URLs with LLM...`);
    
    // Classify all unique URLs at once
    const urlClassifications = await Promise.all(
      uniqueUrls.map(url => this.classifyURLWithLLM(url, patterns))
    );
    
    // Create URL to cluster mapping
    const urlToCluster = {};
    uniqueUrls.forEach((url, index) => {
      urlToCluster[url] = urlClassifications[index];
    });
    
    const clusters = {};
    
    // Process ads using the pre-classified URLs
    for (const ad of adsWithUrls) {
      const urlClassifications = ad.urls.map(url => urlToCluster[url]);
      const mostCommonClassification = this.getMostCommon(urlClassifications);
      
      if (!clusters[mostCommonClassification]) {
        const pattern = patterns.find(p => p.name === mostCommonClassification) || {
          name: mostCommonClassification,
          description: `${mostCommonClassification} URLs`,
          characteristics: ["URL pattern"]
        };
        
        clusters[mostCommonClassification] = {
          ...pattern,
          ads: [],
          total_spend: 0,
          total_revenue: 0,
          total_impressions: 0,
          total_clicks: 0,
          total_purchases: 0
        };
      }
      
      clusters[mostCommonClassification].ads.push(ad);
      clusters[mostCommonClassification].total_spend += parseFloat(ad.total_spend);
      clusters[mostCommonClassification].total_revenue += parseFloat(ad.total_revenue);
      clusters[mostCommonClassification].total_impressions += parseInt(ad.total_impressions);
      clusters[mostCommonClassification].total_clicks += parseInt(ad.total_clicks);
      clusters[mostCommonClassification].total_purchases += parseInt(ad.total_purchases);
    }
    
    // Calculate cluster metrics
    const finalClusters = Object.values(clusters).map(cluster => ({
      ...cluster,
      count: cluster.ads.length,
      avg_roas: cluster.total_spend > 0 ? cluster.total_revenue / cluster.total_spend : 0,
      avg_ctr: cluster.total_impressions > 0 ? (cluster.total_clicks / cluster.total_impressions) * 100 : 0,
      avg_conversion_rate: cluster.total_clicks > 0 ? (cluster.total_purchases / cluster.total_clicks) * 100 : 0
    }));
    
    console.log(`✅ Created ${finalClusters.length} URL clusters using LLM classification:`);
    finalClusters.forEach(cluster => {
      console.log(`   ${cluster.name}: ${cluster.count} ads (avg ROAS: ${cluster.avg_roas.toFixed(2)})`);
    });
    
    return finalClusters;
  }

  getMostCommon(arr) {
    const counts = {};
    arr.forEach(item => {
      counts[item] = (counts[item] || 0) + 1;
    });
    return Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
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
        il.f_headline as image_headline,
        il.f_primary_text as image_primary_text,
        il.f_description as image_description,
        il.f_call_to_action as image_cta,
        vl.clip_sno,
        vl.cf_audio_text_content,
        vl.cf_text_overlay_content,
        vl.cf_visual_description,
        vl.cf_call_to_action_type
      FROM t_ad a
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = a.raw_account_id
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = a.raw_account_id
      WHERE a.raw_ad_id = ANY($1)
      ORDER BY a.raw_ad_id, vl.clip_sno;
    `;
    
    const result = await pool.query(query, [adIds]);
    
    // Process video creative data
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
          video_clips: [],
          video_hook_audio: null,
          video_hook_overlay: null,
          video_cta_audio: null,
          video_cta_overlay: null,
          video_cta_type: null,
          video_visual_descriptions: []
        };
      }
      
      if (row.clip_sno !== null) {
        processedData[row.raw_ad_id].video_clips.push({
          clip_sno: row.clip_sno,
          audio_text_content: row.cf_audio_text_content,
          text_overlay_content: row.cf_text_overlay_content,
          visual_description: row.cf_visual_description,
          call_to_action_type: row.cf_call_to_action_type
        });
      }
    });
    
    // Process video clips to extract hook and CTA
    Object.values(processedData).forEach(ad => {
      if (ad.video_clips.length > 0) {
        // Sort clips by clip_sno
        ad.video_clips.sort((a, b) => a.clip_sno - b.clip_sno);
        
        // First clip as hook
        const firstClip = ad.video_clips[0];
        ad.video_hook_audio = firstClip.audio_text_content;
        ad.video_hook_overlay = firstClip.text_overlay_content;
        
        // Last clip as CTA
        const lastClip = ad.video_clips[ad.video_clips.length - 1];
        ad.video_cta_audio = lastClip.audio_text_content;
        ad.video_cta_overlay = lastClip.text_overlay_content;
        ad.video_cta_type = lastClip.call_to_action_type;
        
        // All visual descriptions
        ad.video_visual_descriptions = ad.video_clips
          .map(clip => clip.visual_description)
          .filter(desc => desc && desc.trim() !== '');
      }
    });
    
    console.log(`✅ Retrieved creative data for ${Object.keys(processedData).length} ads`);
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
      
      // Display URLs
      if (ad.urls.length > 0) {
        console.log(`   🌐 Landing Page URLs:`);
        ad.urls.forEach((url, i) => {
          console.log(`      ${i + 1}. ${url}`);
        });
      } else {
        console.log(`   🌐 Landing Page URLs: None found`);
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
      console.log('🚀 Starting URL Clustering (URL-available ads only)...\n');
      
      // Get ad data
      const adData = await this.getAdData(accountId);
      
      // Filter to only ads with URLs
      const adsWithUrls = adData.filter(ad => ad.urls.length > 0);
      console.log(`📊 Working with ${adsWithUrls.length} ads that have URLs out of ${adData.length} total ads\n`);
      
      if (adsWithUrls.length === 0) {
        console.log('⚠️  No ads with URLs found. Exiting.');
        return;
      }
      
      // Discover URL patterns
      const patterns = await this.discoverURLPatterns(adsWithUrls);
      
      // Cluster ads by URL patterns
      const clusters = await this.clusterAdsByURL(adsWithUrls, patterns);
      
      if (clusters.length === 0) {
        console.log('⚠️  No clusters created. Exiting.');
        return;
      }
      
      // Get creative data for ads with URLs only
      const adIdsWithUrls = adsWithUrls.map(ad => ad.raw_ad_id);
      const creativeData = await this.getCreativeData(adIdsWithUrls);
      
      // Display results for each cluster
      for (const cluster of clusters) {
        const topAds = await this.getTopROASAdsForCluster(cluster);
        this.displayClusterCreativeData(cluster, topAds, creativeData);
      }
      
      console.log('\n✅ URL clustering completed successfully!');
      
    } catch (error) {
      console.error('❌ Error during URL clustering:', error);
    } finally {
      await pool.end();
    }
  }
}

// Run the script
const accountId = process.argv[2];
if (!accountId) {
  console.error('❌ Please provide an account ID as an argument');
  console.log('Usage: node url-clustering.js <account_id>');
  process.exit(1);
}

const clustering = new URLClustering();
clustering.run(accountId);
