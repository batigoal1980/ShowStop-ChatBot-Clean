const express = require('express');
const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const router = express.Router();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/**
 * Get all custom label definitions for an account
 */
router.get('/definitions', async (req, res) => {
  try {
    const accountId = req.headers['x-account-id'];
    
    if (!accountId) {
      return res.status(400).json({
        success: false,
        error: 'Account ID is required'
      });
    }

    const query = `
      SELECT 
        id,
        label_key,
        label_type,
        categorical_values,
        description,
        created_at,
        updated_at
      FROM t_custom_label_definitions
      WHERE account_id = $1
      ORDER BY created_at DESC
    `;

    const result = await pool.query(query, [accountId]);

    res.json({
      success: true,
      definitions: result.rows
    });

  } catch (error) {
    console.error('Error fetching custom label definitions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch custom label definitions'
    });
  }
});

/**
 * Create a new custom label definition
 */
router.post('/definitions', async (req, res) => {
  try {
    const { labelKey, labelType, categoricalValues, description } = req.body;
    const accountId = req.headers['x-account-id'];

    if (!accountId || !labelKey || !labelType) {
      return res.status(400).json({
        success: false,
        error: 'Account ID, label key, and label type are required'
      });
    }

    // Validate label type
    if (!['binary', 'categorical', 'number'].includes(labelType)) {
      return res.status(400).json({
        success: false,
        error: 'Label type must be binary, categorical, or number'
      });
    }

    // Validate categorical values if type is categorical
    if (labelType === 'categorical' && (!categoricalValues || !Array.isArray(categoricalValues) || categoricalValues.length === 0)) {
      return res.status(400).json({
        success: false,
        error: 'Categorical label type requires at least one categorical value'
      });
    }

    const query = `
      INSERT INTO t_custom_label_definitions 
        (account_id, label_key, label_type, categorical_values, description)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;

    const categoricalValuesJson = labelType === 'categorical' ? JSON.stringify(categoricalValues) : null;

    const result = await pool.query(query, [
      accountId,
      labelKey,
      labelType,
      categoricalValuesJson,
      description || null
    ]);

    res.json({
      success: true,
      definition: result.rows[0]
    });

  } catch (error) {
    console.error('Error creating custom label definition:', error);
    
    // Handle unique constraint violation
    if (error.code === '23505') {
      return res.status(400).json({
        success: false,
        error: 'A label with this key already exists for this account'
      });
    }

    res.status(500).json({
      success: false,
      error: 'Failed to create custom label definition'
    });
  }
});

/**
 * Delete a custom label definition and all its values
 */
router.delete('/definitions/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const accountId = req.headers['x-account-id'];

    if (!accountId) {
      return res.status(400).json({
        success: false,
        error: 'Account ID is required'
      });
    }

    // First get the label_key to delete associated labels
    const getDefinitionQuery = `
      SELECT label_key FROM t_custom_label_definitions
      WHERE id = $1 AND account_id = $2
    `;
    const defResult = await pool.query(getDefinitionQuery, [id, accountId]);

    if (defResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Label definition not found'
      });
    }

    const labelKey = defResult.rows[0].label_key;

    // Delete all label values for this label key
    await pool.query(
      'DELETE FROM t_custom_labels WHERE account_id = $1 AND label_key = $2',
      [accountId, labelKey]
    );

    // Delete the definition
    await pool.query(
      'DELETE FROM t_custom_label_definitions WHERE id = $1 AND account_id = $2',
      [id, accountId]
    );

    res.json({
      success: true,
      message: 'Label definition and all associated values deleted'
    });

  } catch (error) {
    console.error('Error deleting custom label definition:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete custom label definition'
    });
  }
});

/**
 * Trigger AI labeling for all assets with a specific label definition
 */
router.post('/label-assets', async (req, res) => {
  try {
    const { labelDefinitionId } = req.body;
    const accountId = req.headers['x-account-id'];

    if (!accountId || !labelDefinitionId) {
      return res.status(400).json({
        success: false,
        error: 'Account ID and label definition ID are required'
      });
    }

    // Get the label definition
    const defQuery = `
      SELECT * FROM t_custom_label_definitions
      WHERE id = $1 AND account_id = $2
    `;
    const defResult = await pool.query(defQuery, [labelDefinitionId, accountId]);

    if (defResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Label definition not found'
      });
    }

    const definition = defResult.rows[0];
    const { label_key, label_type, categorical_values } = definition;

    // Get all assets with their AI metadata (no limit - process all assets)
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

    const assetsResult = await pool.query(assetsQuery, [accountId]);
    const assets = assetsResult.rows;

    if (assets.length === 0) {
      return res.json({
        success: true,
        message: 'No assets found to label',
        labeled: 0
      });
    }

    console.log(`🤖 Starting AI labeling for ${assets.length} assets with label: ${label_key}`);
    console.log(`📊 This will process ALL assets globally (no limit)`);

    // Process assets in batches to avoid overwhelming the API
    const batchSize = 50;
    let labeledCount = 0;
    let errorCount = 0;

    for (let i = 0; i < assets.length; i += batchSize) {
      const batch = assets.slice(i, i + batchSize);
      
      // Prepare prompt for AI
      const prompt = buildLabelingPrompt(batch, definition);
      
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
          console.error('Error parsing AI response:', parseError);
          console.error('Response text:', responseText.substring(0, 500));
          continue;
        }

        // Save labels to database
        for (const asset of batch) {
          const assetId = asset.asset_id;
          // Try multiple keys in case AI returns different identifiers
          const labelValue = labels[assetId] || labels[asset.raw_ad_id] || 
                            labels[`asset_id_${assetId}`] || labels[`raw_ad_id_${asset.raw_ad_id}`];
          
          if (labelValue !== undefined && labelValue !== null) {
            // Validate label value based on type
            let validatedValue = labelValue;
            
            if (label_type === 'binary') {
              // Normalize binary values
              const lowerValue = String(labelValue).toLowerCase().trim();
              if (lowerValue === 'yes' || lowerValue === 'true' || lowerValue === '1') {
                validatedValue = 'yes';
              } else if (lowerValue === 'no' || lowerValue === 'false' || lowerValue === '0') {
                validatedValue = 'no';
              } else {
                console.warn(`Invalid binary value for ${assetId}: ${labelValue}, skipping`);
                continue;
              }
            } else if (label_type === 'categorical') {
              // Parse categorical_values if it's a JSONB array
              let validValues = categorical_values;
              if (Array.isArray(categorical_values)) {
                validValues = categorical_values;
              } else if (typeof categorical_values === 'string') {
                try {
                  validValues = JSON.parse(categorical_values);
                } catch (e) {
                  validValues = [];
                }
              } else {
                validValues = categorical_values || [];
              }
              
              if (!Array.isArray(validValues) || !validValues.includes(labelValue)) {
                console.warn(`Invalid categorical value for ${assetId}: ${labelValue}. Valid values: ${validValues.join(', ')}, skipping`);
                continue;
              }
            } else if (label_type === 'number') {
              const numValue = parseFloat(labelValue);
              if (isNaN(numValue)) {
                console.warn(`Invalid number value for ${assetId}: ${labelValue}, skipping`);
                continue;
              }
              validatedValue = String(numValue);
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
              accountId,
              asset.raw_ad_id,
              asset.ad_name,
              assetId,
              label_key,
              validatedValue
            ]);

            labeledCount++;
          }
        }

      } catch (error) {
        console.error(`Error processing batch ${i / batchSize + 1}:`, error);
        errorCount += batch.length;
      }
    }

    res.json({
      success: true,
      message: `Labeling completed`,
      labeled: labeledCount,
      errors: errorCount,
      total: assets.length
    });

  } catch (error) {
    console.error('Error labeling assets:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to label assets'
    });
  }
});

/**
 * Get labeled assets with custom labels
 */
router.get('/assets', async (req, res) => {
  try {
    const { labelKey, page = 1, limit = 20 } = req.query;
    const accountId = req.headers['x-account-id'];

    if (!accountId) {
      return res.status(400).json({
        success: false,
        error: 'Account ID is required'
      });
    }

    const offset = (page - 1) * limit;

    let query = `
      SELECT 
        cl.raw_ad_id,
        cl.ad_name,
        cl.asset_id,
        cl.label_key,
        cl.label_value,
        cl.is_ai_generated,
        cl.created_at,
        cl.updated_at,
        -- Get media format
        CASE 
          WHEN il.raw_asset_id IS NOT NULL THEN 'Image'
          WHEN vl.raw_asset_id IS NOT NULL THEN 'Video'
          ELSE 'Unknown'
        END as media_format,
        il.url as image_url,
        vl.url as video_url
      FROM t_custom_labels cl
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = cl.asset_id AND il.raw_account_id = $1
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = cl.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
      WHERE cl.account_id = $1
    `;

    const params = [accountId];
    
    if (labelKey) {
      query += ` AND cl.label_key = $2`;
      params.push(labelKey);
    }

    query += ` ORDER BY cl.updated_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);

    // Get total count
    let countQuery = `
      SELECT COUNT(*) as total
      FROM t_custom_labels
      WHERE account_id = $1
    `;
    const countParams = [accountId];
    
    if (labelKey) {
      countQuery += ` AND label_key = $2`;
      countParams.push(labelKey);
    }

    const countResult = await pool.query(countQuery, countParams);
    const total = parseInt(countResult.rows[0].total);

    res.json({
      success: true,
      assets: result.rows,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / limit)
    });

  } catch (error) {
    console.error('Error fetching labeled assets:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch labeled assets'
    });
  }
});

/**
 * Update a custom label value manually
 */
router.put('/assets/:assetId/:labelKey', async (req, res) => {
  try {
    const { assetId, labelKey } = req.params;
    const { labelValue } = req.body;
    const accountId = req.headers['x-account-id'];

    if (!accountId || !labelValue) {
      return res.status(400).json({
        success: false,
        error: 'Account ID and label value are required'
      });
    }

    // Get the label definition to validate the value
    const defQuery = `
      SELECT * FROM t_custom_label_definitions
      WHERE account_id = $1 AND label_key = $2
    `;
    const defResult = await pool.query(defQuery, [accountId, labelKey]);

    if (defResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Label definition not found'
      });
    }

    const definition = defResult.rows[0];
    let validatedValue = labelValue;

    // Validate based on type
    if (definition.label_type === 'binary') {
      const lowerValue = String(labelValue).toLowerCase().trim();
      if (lowerValue === 'yes' || lowerValue === 'true' || lowerValue === '1') {
        validatedValue = 'yes';
      } else if (lowerValue === 'no' || lowerValue === 'false' || lowerValue === '0') {
        validatedValue = 'no';
      } else {
        return res.status(400).json({
          success: false,
          error: 'Binary label value must be yes or no'
        });
      }
    } else if (definition.label_type === 'categorical') {
      const validValues = definition.categorical_values || [];
      if (!validValues.includes(labelValue)) {
        return res.status(400).json({
          success: false,
          error: `Categorical label value must be one of: ${validValues.join(', ')}`
        });
      }
    } else if (definition.label_type === 'number') {
      const numValue = parseFloat(labelValue);
      if (isNaN(numValue)) {
        return res.status(400).json({
          success: false,
          error: 'Number label value must be a valid number'
        });
      }
      validatedValue = String(numValue);
    }

    // Get ad_name and raw_ad_id for the asset
    const assetQuery = `
      SELECT raw_ad_id, name as ad_name
      FROM t_ad
      WHERE asset_id = $1 AND raw_account_id = $2
      LIMIT 1
    `;
    const assetResult = await pool.query(assetQuery, [assetId, accountId]);

    if (assetResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Asset not found'
      });
    }

    const { raw_ad_id, ad_name } = assetResult.rows[0];

    // Update or insert label
    await pool.query(`
      INSERT INTO t_custom_labels 
        (account_id, raw_ad_id, ad_name, asset_id, label_key, label_value, is_ai_generated)
      VALUES ($1, $2, $3, $4, $5, $6, false)
      ON CONFLICT (account_id, asset_id, label_key)
      DO UPDATE SET
        label_value = EXCLUDED.label_value,
        is_ai_generated = false,
        updated_at = NOW()
    `, [accountId, raw_ad_id, ad_name, assetId, labelKey, validatedValue]);

    res.json({
      success: true,
      message: 'Label updated successfully'
    });

  } catch (error) {
    console.error('Error updating label:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update label'
    });
  }
});

/**
 * Build AI prompt for labeling assets
 */
function buildLabelingPrompt(assets, definition) {
  const { label_key, label_type, categorical_values, description } = definition;

  // Build asset data string
  const assetData = assets.map(asset => {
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

  // Parse categorical_values if it's a JSONB array
  let validCategoricalValues = categorical_values;
  if (Array.isArray(categorical_values)) {
    validCategoricalValues = categorical_values;
  } else if (typeof categorical_values === 'string') {
    try {
      validCategoricalValues = JSON.parse(categorical_values);
    } catch (e) {
      validCategoricalValues = [];
    }
  } else {
    validCategoricalValues = categorical_values || [];
  }

  let typeInstructions = '';
  if (label_type === 'binary') {
    typeInstructions = 'Return "yes" or "no" for each asset.';
  } else if (label_type === 'categorical') {
    typeInstructions = `Return one of these values for each asset: ${validCategoricalValues.join(', ')}`;
  } else if (label_type === 'number') {
    typeInstructions = 'Return a numeric value (as a number, not a string) for each asset.';
  }

  const prompt = `You are an expert at analyzing ad creatives and labeling them based on specific criteria.

TASK: Label each asset based on the following label definition:
- Label Key: ${label_key}
- Label Type: ${label_type}
${description ? `- Description: ${description}` : ''}
${label_type === 'categorical' && validCategoricalValues.length > 0 ? `- Valid Values: ${validCategoricalValues.join(', ')}` : ''}

INSTRUCTIONS:
${typeInstructions}
Analyze each asset's metadata (headline, description, ad type, product category, etc.) to determine the appropriate label value.
Use the asset_id field from each asset as the key in your response JSON.

CRITICAL: Return ONLY valid JSON. No markdown code blocks, no explanatory text before or after. Start with { and end with }.
Use this exact format where keys are the asset_id values:
{
  "asset_id_value_1": "label_value_1",
  "asset_id_value_2": "label_value_2",
  ...
}

For binary labels, use exactly "yes" or "no" (lowercase).
For categorical labels, use one of the provided values exactly as shown.
For number labels, use a numeric value (not a string).

Asset data to analyze:
${JSON.stringify(assetData, null, 2)}`;

  return prompt;
}

module.exports = router;

