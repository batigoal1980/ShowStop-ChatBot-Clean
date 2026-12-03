const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const ACCOUNT_ID = 'act_1000000000000001';
const LABEL_KEY = 'creator race';
const LABEL_TYPE = 'categorical';
const CATEGORICAL_VALUES = ['Asian', 'White', 'Black', 'Else'];
const DESCRIPTION = 'main creator race in the ads';

async function labelAllAssets() {
  try {
    console.log(`🚀 Starting labeling process for account: ${ACCOUNT_ID}`);
    console.log(`📋 Label: ${LABEL_KEY} (${LABEL_TYPE})`);
    console.log(`📝 Values: ${CATEGORICAL_VALUES.join(', ')}`);

    // Step 1: Get or create label definition
    let definitionId;
    const checkDefQuery = `
      SELECT id FROM t_custom_label_definitions
      WHERE account_id = $1 AND label_key = $2
    `;
    const defResult = await pool.query(checkDefQuery, [ACCOUNT_ID, LABEL_KEY]);

    if (defResult.rows.length > 0) {
      definitionId = defResult.rows[0].id;
      console.log(`✅ Found existing label definition (ID: ${definitionId})`);
    } else {
      // Create new definition
      const createDefQuery = `
        INSERT INTO t_custom_label_definitions 
          (account_id, label_key, label_type, categorical_values, description)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
      `;
      const createResult = await pool.query(createDefQuery, [
        ACCOUNT_ID,
        LABEL_KEY,
        LABEL_TYPE,
        JSON.stringify(CATEGORICAL_VALUES),
        DESCRIPTION
      ]);
      definitionId = createResult.rows[0].id;
      console.log(`✅ Created new label definition (ID: ${definitionId})`);
    }

    // Step 2: Get all assets with their AI metadata
    console.log(`\n📊 Fetching all assets...`);
    const assetsQuery = `
      SELECT DISTINCT
        a.raw_ad_id,
        a.name as ad_name,
        a.asset_id,
        -- Image labels
        il.f_headline,
        il.f_primary_text,
        il.f_description,
        il.f_ad_type,
        il.f_product_category,
        il.f_value_proposition,
        il.f_talent_actions,
        il.f_setting,
        il.f_content_category,
        -- Video labels
        vl.cf_audio_text_content,
        vl.cf_text_overlay_content,
        vl.cf_visual_description,
        vl.video_ad_type,
        vl.video_product_category,
        vl.video_value_proposition,
        -- Determine media type
        CASE 
          WHEN il.raw_asset_id IS NOT NULL THEN 'Image'
          WHEN vl.raw_asset_id IS NOT NULL THEN 'Video'
          ELSE 'Unknown'
        END as media_format
      FROM t_ad a
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
      WHERE a.raw_account_id = $1
        AND a.asset_id IS NOT NULL
        AND (il.raw_asset_id IS NOT NULL OR vl.raw_asset_id IS NOT NULL)
      ORDER BY a.raw_ad_id
    `;

    const assetsResult = await pool.query(assetsQuery, [ACCOUNT_ID]);
    const assets = assetsResult.rows;

    if (assets.length === 0) {
      console.log('❌ No assets found to label');
      return;
    }

    console.log(`✅ Found ${assets.length} assets to label`);

    // Step 3: Process assets in batches
    const batchSize = 50;
    let labeledCount = 0;
    let errorCount = 0;
    const totalBatches = Math.ceil(assets.length / batchSize);

    for (let i = 0; i < assets.length; i += batchSize) {
      const batch = assets.slice(i, i + batchSize);
      const batchNumber = Math.floor(i / batchSize) + 1;
      
      console.log(`\n📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} assets)...`);

      // Build prompt for AI
      const assetData = batch.map(asset => {
        const metadata = {
          asset_id: asset.asset_id,
          raw_ad_id: asset.raw_ad_id,
          ad_name: asset.ad_name,
          media_format: asset.media_format,
          headline: asset.f_headline || asset.cf_audio_text_content || '',
          primary_text: asset.f_primary_text || asset.cf_text_overlay_content || '',
          description: asset.f_description || asset.cf_visual_description || '',
          ad_type: asset.f_ad_type || asset.video_ad_type || '',
          product_category: asset.f_product_category || asset.video_product_category || '',
          value_proposition: asset.f_value_proposition || asset.video_value_proposition || '',
          talent_actions: asset.f_talent_actions || '',
          setting: asset.f_setting || '',
          content_category: asset.f_content_category || ''
        };
        return metadata;
      });

      const prompt = `You are an expert at analyzing ad creatives and identifying the race/ethnicity of the main creator or talent featured in the ad.

TASK: Label each asset based on the race/ethnicity of the main creator/talent shown in the ad.

INSTRUCTIONS:
- Analyze each asset's metadata (headline, description, visual description, talent information, etc.) to determine the race/ethnicity of the main creator
- Return one of these values for each asset: ${CATEGORICAL_VALUES.join(', ')}
- Use "Else" if the race/ethnicity doesn't clearly fit into Asian, White, or Black, or if no person is clearly shown
- Use the asset_id field from each asset as the key in your response JSON

CRITICAL: Return ONLY valid JSON. No markdown code blocks, no explanatory text before or after. Start with { and end with }.
Use this exact format where keys are the asset_id values:
{
  "asset_id_value_1": "White",
  "asset_id_value_2": "Asian",
  ...
}

Asset data to analyze:
${JSON.stringify(assetData, null, 2)}`;

      try {
        // Call Gemini API
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
        const result = await model.generateContent(prompt);
        const response = await result.response;
        const responseText = response.text();
        
        // Parse JSON response
        let labels;
        try {
          // Try to extract JSON from markdown code blocks if present
          const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/) || 
                           responseText.match(/```\s*([\s\S]*?)\s*```/);
          const jsonText = jsonMatch ? jsonMatch[1] : responseText;
          labels = JSON.parse(jsonText);
        } catch (parseError) {
          console.error(`❌ Error parsing AI response for batch ${batchNumber}:`, parseError);
          console.error('Response text (first 500 chars):', responseText.substring(0, 500));
          errorCount += batch.length;
          continue;
        }

        // Save labels to database
        for (const asset of batch) {
          const assetId = asset.asset_id;
          // Try multiple keys in case AI returns different identifiers
          const labelValue = labels[assetId] || labels[asset.raw_ad_id] || 
                            labels[`asset_id_${assetId}`] || labels[`raw_ad_id_${asset.raw_ad_id}`];
          
          if (labelValue !== undefined && labelValue !== null) {
            // Validate categorical value
            if (!CATEGORICAL_VALUES.includes(labelValue)) {
              console.warn(`⚠️  Invalid categorical value for ${assetId}: ${labelValue}, skipping`);
              errorCount++;
              continue;
            }

            // Insert or update label
            await pool.query(`
              INSERT INTO t_custom_labels 
                (account_id, raw_ad_id, ad_name, asset_id, label_key, label_value, is_ai_generated)
              VALUES ($1, $2, $3, $4, $5, $6, true)
              ON CONFLICT (account_id, asset_id, label_key)
              DO UPDATE SET
                label_value = EXCLUDED.label_value,
                is_ai_generated = true,
                updated_at = NOW()
            `, [
              ACCOUNT_ID,
              asset.raw_ad_id,
              asset.ad_name,
              assetId,
              LABEL_KEY,
              labelValue
            ]);

            labeledCount++;
          } else {
            console.warn(`⚠️  No label value found for asset ${assetId}`);
            errorCount++;
          }
        }

        console.log(`✅ Batch ${batchNumber} completed: ${labeledCount} labeled so far`);

      } catch (error) {
        console.error(`❌ Error processing batch ${batchNumber}:`, error.message);
        errorCount += batch.length;
      }
    }

    console.log(`\n✨ Labeling completed!`);
    console.log(`✅ Successfully labeled: ${labeledCount} assets`);
    console.log(`❌ Errors: ${errorCount} assets`);
    console.log(`📊 Total processed: ${assets.length} assets`);

  } catch (error) {
    console.error('❌ Fatal error:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

// Run the script
if (require.main === module) {
  labelAllAssets()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { labelAllAssets };

