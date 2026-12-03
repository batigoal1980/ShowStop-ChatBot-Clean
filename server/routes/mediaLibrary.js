const express = require('express');
const { Pool } = require('pg');
const router = express.Router();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

/**
 * Get ads with labels and performance data for media library
 */
router.get('/ads', async (req, res) => {
  try {
    const { page = 1, limit = 20, type = 'all', sortBy = 'roas', sortOrder = 'desc', sortColumn, search, days = '30', startDate, endDate, export: isExport, searchLogic = 'AND', searchMode = 'include' } = req.query;
    
    
    // Ensure days is a valid number
    const validDays = parseInt(days) || 30;
    const accountId = req.headers['x-account-id'] || 'act_1000000000000002'; // Default for testing
    
    const offset = (page - 1) * limit;
    
    // For export, get all data without pagination
    const queryLimit = isExport === 'true' ? 10000 : limit; // Large limit for export
    const queryOffset = isExport === 'true' ? 0 : offset;
    
    // Build WHERE clause based on media type
    let mediaTypeFilter = '';
    if (type === 'image') {
      mediaTypeFilter = 'AND il.raw_asset_id IS NOT NULL';
    } else if (type === 'video') {
      mediaTypeFilter = 'AND vl.raw_asset_id IS NOT NULL';
    }
    
    // Build search filter - support multiple keywords with OR/AND logic and include/exclude mode
    let searchFilter = '';
    if (search && search.trim()) {
      // Split search string into keywords (for OR logic)
      const keywords = search.trim().split(/\s+/).filter(k => k.length > 0);
      
      let conditions = '';
      if (keywords.length === 1) {
        // Single keyword
        conditions = `a.name ILIKE '%${keywords[0]}%'`;
      } else if (searchLogic === 'OR') {
        // Multiple keywords with OR logic
        conditions = keywords.map(keyword => `a.name ILIKE '%${keyword}%'`).join(' OR ');
      } else {
        // Multiple keywords with AND logic (default)
        conditions = keywords.map(keyword => `a.name ILIKE '%${keyword}%'`).join(' AND ');
      }
      
      // Apply include/exclude mode
      if (searchMode === 'exclude') {
        searchFilter = `AND NOT (${conditions})`;
      } else {
        searchFilter = `AND (${conditions})`;
      }
      
    }
    
    // Build date range filter
    let dateFilter = '';
    if (startDate && endDate) {
      dateFilter = `AND date >= '${startDate}' AND date <= '${endDate}'`;
    } else {
      // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
      dateFilter = `AND date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${validDays} days'`;
    }

    // Build ORDER BY clause
    const validSortFields = ['roas', 'total_revenue', 'total_spend', 'ctr', 'total_impressions', 'ad_name', 'format', 'thumbstop', 'hold_rate'];
    let sortField = 'roas';
    let sortDirection = sortOrder === 'asc' ? 'ASC' : 'DESC';
    
    // Use sortColumn if provided, otherwise fall back to sortBy
    if (sortColumn && validSortFields.includes(sortColumn)) {
      sortField = sortColumn;
    } else if (sortBy && validSortFields.includes(sortBy)) {
      sortField = sortBy;
    }
    
    // Handle special cases for column sorting
    if (sortColumn && sortColumn.startsWith('f_') || sortColumn && sortColumn.startsWith('cf_') || sortColumn && sortColumn.startsWith('video_')) {
      sortField = sortColumn;
    }

    const query = `
      WITH ad_performance AS (
        SELECT 
          raw_ad_id,
          SUM(purchase_value) as total_revenue,
          SUM(spend) as total_spend,
          SUM(impressions) as total_impressions,
          SUM(clicks) as total_clicks,
          SUM(purchases) as total_purchases,
          CASE WHEN SUM(impressions) > 0 THEN (SUM(clicks)::float / SUM(impressions)::float) * 100 ELSE 0 END as ctr,
          CASE WHEN SUM(spend) > 0 THEN SUM(purchase_value)::float / SUM(spend)::float ELSE 0 END as roas,
          CASE WHEN SUM(purchases) > 0 THEN SUM(spend)::float / SUM(purchases)::float ELSE 0 END as cpa,
          AVG(thumbstop) * 100 as thumbstop,
          AVG(hold_rate) * 100 as hold_rate
        FROM t_ad_daily_performance 
        WHERE raw_account_id = $1
          ${dateFilter}
        GROUP BY raw_ad_id
      ),
      ad_data AS (
        SELECT 
          a.raw_ad_id,
          a.name as ad_name,
          a.asset_id,
          a.status,
          CASE 
            WHEN il.raw_asset_id IS NOT NULL THEN 'Image'
            WHEN vl.raw_asset_id IS NOT NULL THEN 'Video'
            ELSE 'Unknown'
          END as format,
          il.url as image_url,
          vl.url as video_url,
          -- Check if asset has any custom labels
          CASE 
            WHEN EXISTS (
              SELECT 1 FROM t_custom_labels cl 
              WHERE cl.asset_id = a.asset_id 
              AND cl.account_id = $1 
              AND cl.label_value IS NOT NULL 
              AND cl.label_value != ''
            ) THEN 1 
            ELSE 0 
          END as has_custom_labels,
          -- Image creative labels
          il.f_ad_type,
          il.f_product_category,
          il.f_value_proposition,
          il.f_face_present,
          il.f_direct_gaze,
          il.f_emotional_expression,
          il.f_professional_style,
          il.f_ugc_style,
          il.f_product_shown,
          il.f_bright_colors,
          il.f_neutral_colors,
          il.f_celebrity_shown,
          il.f_multiple_subjects,
          il.f_before_after_visual,
          il.f_split_screen_horiz,
          il.f_split_screen_vert,
          il.f_motion_cue,
          il.f_graphic_effects,
          il.f_star_rating,
          il.f_poor_quality,
          il.f_blurry,
          il.f_text_overlay_presence,
          il.f_call_to_action,
          il.f_product_presentation,
          il.f_setting,
          il.f_talent_age_range,
          il.f_talent_diversity,
          il.f_talent_gender,
          il.f_talent_quantity,
          il.f_talent_relationship,
          il.f_talent_type,
          il.f_talent_actions,
          il.f_call_to_action_type,
          il.f_price_display,
          il.f_promotion_type,
          il.f_social_proof_type,
          il.f_urgency_element,
          il.f_text_alignment,
          il.f_text_background,
          il.f_text_case,
          il.f_text_color,
          il.f_text_font,
          il.f_text_position,
          il.f_text_size,
          il.f_text_weight,
          il.f_text_overlays,
          il.f_brand_elements,
          il.f_camera_work,
          il.f_content_category,
          il.f_dominant_color,
          il.f_graphics_or_effects,
          il.f_key_moments,
          il.f_lighting,
          il.f_logo_position,
          il.f_person_position,
          il.f_product_position,
          il.f_headline,
          il.f_primary_text,
          il.f_description,
          il.f_char_count,
          il.f_word_count,
          il.f_exclamation_count,
          il.f_readability_score,
          il.f_sentiment_score,
          il.f_brightness_mean,
          il.f_colorfulness_score,
          il.f_face_area_ratio,
          il.f_face_count,
          il.f_logo_area_ratio,
          il.f_object_count,
          il.f_product_size_ratio,
          il.f_smile_score,
          il.f_visual_clutter_score,
          il.f_text_area_ratio,
          il.f_text_contrast_ratio,
          -- Video creative labels
          vl.video_ad_type,
          vl.video_product_category,
          vl.video_value_proposition,
          vl.video_width,
          vl.video_height,
          vl.video_fps,
          vl.video_frames,
          vl.video_duration,
          vl.video_size,
          vl.video_aspect_ratio,
          vl.video_has_transcript,
          -- Audio Features
          vl.cf_asmr_sound_effects,
          vl.cf_captions_and_voiceover_match,
          vl.cf_music_playing,
          vl.cf_silence,
          vl.cf_voiceover,
          vl.cf_audio_quality,
          vl.cf_audio_volume,
          vl.cf_background_noise,
          vl.cf_speaking_pace,
          vl.cf_voice_accent,
          vl.cf_voice_age,
          vl.cf_voice_gender,
          vl.cf_voice_presence,
          vl.cf_voice_tone,
          -- Visual Features
          vl.cf_animation,
          vl.cf_before_after_benefits_demonstrated,
          vl.cf_blurry_out_of_focus,
          vl.cf_bright_colors,
          vl.cf_celebrity_shown,
          vl.cf_creator_face_close_up,
          vl.cf_dynamic_motion,
          vl.cf_emojis_used,
          vl.cf_emotional_reaction,
          vl.cf_media_split_screen_horizontal,
          vl.cf_media_split_screen_vertical,
          vl.cf_multiple_creator_shown,
          vl.cf_neutral_colors,
          vl.cf_online_review_screenshot,
          vl.cf_person_speaking_to_camera,
          vl.cf_poor_lighting,
          vl.cf_product_demonstrated,
          vl.cf_professional_videography,
          vl.cf_tiktok_comment,
          vl.cf_transition_effects,
          vl.cf_ugc_amateur_videography,
          -- Content Features
          vl.cf_brand_mentioned_in_captions,
          vl.cf_problem_statement,
          vl.cf_question,
          vl.cf_curiosity_gap,
          -- Talent & People
          vl.cf_talent_age_range,
          vl.cf_talent_diversity,
          vl.cf_talent_gender,
          vl.cf_talent_quantity,
          vl.cf_talent_relationship,
          vl.cf_talent_type,
          vl.cf_talent_actions,
          -- Music & Sound
          vl.cf_music_genre,
          vl.cf_music_mood,
          vl.cf_music_presence,
          vl.cf_music_tempo,
          vl.cf_music_volume,
          vl.cf_sound_effects,
          -- Marketing Elements
          vl.cf_call_to_action_type,
          vl.cf_price_display,
          vl.cf_promotion_type,
          vl.cf_social_proof_type,
          vl.cf_urgency_element,
          -- Text & Graphics
          vl.cf_text_alignment,
          vl.cf_text_animation,
          vl.cf_text_background,
          vl.cf_text_case,
          vl.cf_text_color,
          vl.cf_text_font,
          vl.cf_text_overlay_presence,
          vl.cf_text_position,
          vl.cf_text_size,
          vl.cf_text_weight,
          vl.cf_text_overlays,
          -- Visual Design
          vl.cf_brand_elements,
          vl.cf_camera_work,
          vl.cf_content_category,
          vl.cf_dominant_color,
          vl.cf_graphics_or_effects,
          vl.cf_key_moments,
          vl.cf_lighting,
          vl.cf_logo_position,
          vl.cf_person_position,
          vl.cf_product_position,
          vl.cf_product_presentation,
          vl.cf_setting,
          vl.cf_transitions,
          -- Text Content
          vl.cf_audio_text_content,
          vl.cf_text_overlay_content,
          vl.cf_visual_description,
          -- Performance metrics
          ap.total_revenue,
          ap.total_spend,
          ap.total_impressions,
          ap.total_clicks,
          ap.total_purchases,
          ap.ctr,
          ap.roas,
          ap.cpa,
          ap.thumbstop,
          ap.hold_rate
        FROM t_ad a
        LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
        LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
        LEFT JOIN ad_performance ap ON ap.raw_ad_id = a.raw_ad_id
        WHERE a.raw_account_id = $1
          AND ap.raw_ad_id IS NOT NULL
          AND a.asset_id IS NOT NULL
          AND (il.url IS NOT NULL OR vl.url IS NOT NULL)
          ${mediaTypeFilter}
          ${searchFilter}
        ORDER BY has_custom_labels DESC, ${sortField} ${sortDirection} NULLS LAST
        LIMIT $2 OFFSET $3
      )
      SELECT * FROM ad_data;
    `;

    const countQuery = `
      WITH ad_performance AS (
        SELECT 
          raw_ad_id,
          SUM(purchase_value) as total_revenue,
          SUM(spend) as total_spend,
          SUM(impressions) as total_impressions,
          SUM(clicks) as total_clicks,
          SUM(purchases) as total_purchases,
          CASE WHEN SUM(impressions) > 0 THEN (SUM(clicks)::float / SUM(impressions)::float) * 100 ELSE 0 END as ctr,
          CASE WHEN SUM(spend) > 0 THEN SUM(purchase_value)::float / SUM(spend)::float ELSE 0 END as roas,
          CASE WHEN SUM(purchases) > 0 THEN SUM(spend)::float / SUM(purchases)::float ELSE 0 END as cpa,
          AVG(thumbstop) * 100 as thumbstop,
          AVG(hold_rate) * 100 as hold_rate
        FROM t_ad_daily_performance 
        WHERE raw_account_id = $1
          ${dateFilter}
        GROUP BY raw_ad_id
      )
      SELECT COUNT(*) as total
      FROM t_ad a
      LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = $1
      LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = $1 AND vl.clip_sno = 1
      LEFT JOIN ad_performance ap ON ap.raw_ad_id = a.raw_ad_id
      WHERE a.raw_account_id = $1
        AND ap.raw_ad_id IS NOT NULL
        ${mediaTypeFilter}
        ${searchFilter}
    `;

    const [adsResult, countResult] = await Promise.all([
      pool.query(query, [accountId, queryLimit, queryOffset]),
      pool.query(countQuery, [accountId])
    ]);

    const totalAds = parseInt(countResult.rows[0].total);
    const totalPages = Math.ceil(totalAds / limit);

    // Get categorical options for dropdowns
    const categoricalOptions = await getCategoricalOptions(accountId);

    res.json({
      success: true,
      ads: adsResult.rows,
      totalPages,
      currentPage: parseInt(page),
      totalAds,
      categoricalOptions
    });

  } catch (error) {
    console.error('Error fetching media library ads:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch media library data'
    });
  }
});

/**
 * Update a creative label
 */
router.post('/update-label', async (req, res) => {
  try {
    const { adId, field, value } = req.body;
    const accountId = req.headers['x-account-id'] || 'act_1000000000000002';

    if (!adId || !field) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: adId and field'
      });
    }

    // Determine which table to update based on field prefix
    let tableName, assetIdField;
    if (field.startsWith('f_')) {
      tableName = 't_ad_image_labelings';
      assetIdField = 'raw_asset_id';
    } else if (field.startsWith('cf_') || field.startsWith('video_')) {
      tableName = 't_ad_video_labelings';
      assetIdField = 'raw_asset_id';
    } else {
      return res.status(400).json({
        success: false,
        error: 'Invalid field name'
      });
    }

    // Get the asset_id for this ad
    const assetQuery = `
      SELECT asset_id 
      FROM t_ad 
      WHERE raw_ad_id = $1 AND raw_account_id = $2
    `;
    const assetResult = await pool.query(assetQuery, [adId, accountId]);
    
    if (assetResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Ad not found'
      });
    }

    const assetId = assetResult.rows[0].asset_id;

    // Update the label
    const updateQuery = `
      UPDATE ${tableName} 
      SET ${field} = $1, updated_at = CURRENT_TIMESTAMP
      WHERE ${assetIdField} = $2 AND raw_account_id = $3
    `;

    await pool.query(updateQuery, [value, assetId, accountId]);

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
 * Get categorical options for dropdowns
 */
async function getCategoricalOptions(accountId) {
  try {
    const options = {};

    // Image categorical fields
    const imageFields = [
      'f_ad_type', 'f_product_category', 'f_value_proposition', 'f_talent_age_range',
      'f_talent_diversity', 'f_talent_gender', 'f_talent_quantity', 'f_talent_relationship',
      'f_talent_type', 'f_talent_actions', 'f_call_to_action_type', 'f_price_display',
      'f_promotion_type', 'f_social_proof_type', 'f_urgency_element', 'f_text_alignment',
      'f_text_background', 'f_text_case', 'f_text_color',
      'f_text_font', 'f_text_position', 'f_text_size', 'f_text_weight',
      'f_text_overlays', 'f_brand_elements', 'f_camera_work', 'f_content_category',
      'f_dominant_color', 'f_graphics_or_effects', 'f_key_moments', 'f_lighting',
      'f_logo_position', 'f_person_position', 'f_product_position'
    ];

    // Video categorical fields
    const videoFields = [
      'video_ad_type', 'video_product_category', 'video_value_proposition',
      'cf_audio_quality', 'cf_audio_volume', 'cf_background_noise', 'cf_speaking_pace',
      'cf_voice_accent', 'cf_voice_age', 'cf_voice_gender', 'cf_voice_presence',
      'cf_voice_tone', 'cf_talent_age_range', 'cf_talent_diversity', 'cf_talent_gender',
      'cf_talent_quantity', 'cf_talent_relationship', 'cf_talent_type', 'cf_talent_actions',
      'cf_music_genre', 'cf_music_mood', 'cf_music_presence', 'cf_music_tempo',
      'cf_music_volume', 'cf_sound_effects', 'cf_call_to_action_type', 'cf_price_display',
      'cf_promotion_type', 'cf_social_proof_type', 'cf_urgency_element', 'cf_text_alignment',
      'cf_text_animation', 'cf_text_background', 'cf_text_case', 'cf_text_color',
      'cf_text_font', 'cf_text_overlay_presence', 'cf_text_position', 'cf_text_size',
      'cf_text_weight', 'cf_text_overlays', 'cf_brand_elements', 'cf_camera_work',
      'cf_content_category', 'cf_dominant_color', 'cf_graphics_or_effects', 'cf_key_moments',
      'cf_lighting', 'cf_logo_position', 'cf_person_position', 'cf_product_position',
      'cf_product_presentation', 'cf_setting', 'cf_transitions'
    ];

    // Get image options
    for (const field of imageFields) {
      const query = `
        SELECT DISTINCT ${field} as value
        FROM t_ad_image_labelings
        WHERE raw_account_id = $1 AND ${field} IS NOT NULL AND ${field} != ''
        ORDER BY ${field}
        LIMIT 50
      `;
      const result = await pool.query(query, [accountId]);
      options[field] = result.rows.map(row => row.value);
    }

    // Get video options
    for (const field of videoFields) {
      const query = `
        SELECT DISTINCT ${field} as value
        FROM t_ad_video_labelings
        WHERE raw_account_id = $1 AND ${field} IS NOT NULL AND ${field} != ''
        ORDER BY ${field}
        LIMIT 50
      `;
      const result = await pool.query(query, [accountId]);
      options[field] = result.rows.map(row => row.value);
    }

    return options;

  } catch (error) {
    console.error('Error getting categorical options:', error);
    return {};
  }
}

module.exports = router;
