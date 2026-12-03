// Creative Attributes Correlation Queries - Exact copy from user provided queries

// Helper function to build ad name filter clause with include/exclude support
const buildAdNameFilterClause = (adNameFilter) => {
  if (!adNameFilter) return '';
  
  // Handle both string (legacy) and object (new) formats
  let keywords = [];
  let logic = 'AND';
  let mode = 'include';
  
  if (typeof adNameFilter === 'string') {
    // Legacy string format - split by spaces
    keywords = adNameFilter.trim().split(/\s+/).filter(k => k.length > 0);
  } else if (typeof adNameFilter === 'object') {
    // New object format with keywords array, logic, and mode
    if (Array.isArray(adNameFilter.keywords)) {
      keywords = adNameFilter.keywords.filter(k => k && k.trim());
      logic = adNameFilter.logic || 'AND';
      mode = adNameFilter.mode || 'include';
    }
  }
  
  if (keywords.length === 0) return '';
  
  // Build individual keyword conditions
  const keywordConditions = keywords.map(keyword => 
    `a.name ILIKE '%${keyword.trim()}%'`
  );
  
  // Join with AND or OR logic
  const joinOperator = logic === 'OR' ? ' OR ' : ' AND ';
  const combinedCondition = keywordConditions.join(joinOperator);
  
  // Apply include/exclude mode
  if (mode === 'exclude') {
    return `AND NOT (${combinedCondition})`;
  } else {
    return `AND (${combinedCondition})`;
  }
};

export const getStaticCorrelationQuery = (accountId, startDate = null, endDate = null, adNameFilter = null, selectedRange = 7, minSpendThreshold = 100, correlationMetric = 'roas') => `WITH perf AS (
  SELECT
    a.raw_ad_id,
    a.raw_account_id,
    CASE WHEN SUM(d.spend) > 0 THEN SUM(d.purchase_value)::float / SUM(d.spend)::float ELSE 0 END AS roas,
    SUM(d.spend)::float AS spend,
    SUM(d.purchase_value)::float AS revenue,
    CASE WHEN SUM(d.impressions) > 0 THEN (SUM(d.clicks)::float / SUM(d.impressions)::float) * 100 ELSE 0 END AS ctr,
    CASE WHEN SUM(d.purchases) > 0 THEN SUM(d.spend)::float / SUM(d.purchases)::float ELSE 0 END AS cpa
  FROM t_ad a
  JOIN t_ad_daily_performance d
    ON d.raw_ad_id = a.raw_ad_id
  WHERE a.raw_account_id = '${accountId}'
    ${startDate && endDate 
      ? `AND d.date >= ${startDate} AND d.date <= ${endDate}`
      : `AND d.date >= CURRENT_DATE - INTERVAL '${selectedRange} days'`}
${buildAdNameFilterClause(adNameFilter)}
  GROUP BY a.raw_ad_id, a.raw_account_id
  HAVING SUM(d.impressions) >= 100 
    AND SUM(d.spend) >= ${minSpendThreshold}
),
base AS (
  SELECT
    f.*,
    p.roas,
    p.spend,
    p.revenue,
    p.ctr,
    p.cpa
  FROM t_ad_image_labelings f
  JOIN t_ad a ON a.asset_id = f.raw_asset_id
  JOIN perf p ON p.raw_ad_id = a.raw_ad_id
  WHERE p.roas IS NOT NULL
),

/* ---- Binary flag features -> create ON/OFF levels ---- */
corrs_flags AS (
  SELECT feature, level,
         corr(indicator, ${correlationMetric}) AS r,
         AVG(${correlationMetric}) FILTER (WHERE level = 'on' AND indicator = 1.0) AS avg_${correlationMetric},
         SUM(DISTINCT CASE WHEN level = 'on' AND indicator = 1.0 THEN spend END) AS total_spend
  FROM (
    /* Define each flag as two rows: one for ON, one for OFF */
    SELECT 'f_cta_presence' AS feature, 'on'  AS level, (CASE WHEN f_cta_presence              > 0 THEN 1.0 ELSE 0.0 END)::float AS indicator, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_cta_presence',                     'off',         (CASE WHEN f_cta_presence              = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_discount_flag', 'on',  (CASE WHEN f_discount_flag             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_discount_flag', 'off', (CASE WHEN f_discount_flag             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_social_proof_flag', 'on',  (CASE WHEN f_social_proof_flag        > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_social_proof_flag', 'off', (CASE WHEN f_social_proof_flag        = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_urgency_flag', 'on',  (CASE WHEN f_urgency_flag              > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_urgency_flag', 'off', (CASE WHEN f_urgency_flag              = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_comment_overlay', 'on',  (CASE WHEN f_comment_overlay           > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_comment_overlay', 'off', (CASE WHEN f_comment_overlay           = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_curiosity_gap_text', 'on',  (CASE WHEN f_curiosity_gap_text        > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_curiosity_gap_text', 'off', (CASE WHEN f_curiosity_gap_text        = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_emoji_in_text', 'on',  (CASE WHEN f_emoji_in_text             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_emoji_in_text', 'off', (CASE WHEN f_emoji_in_text             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_problem_text', 'on',  (CASE WHEN f_problem_text              > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_problem_text', 'off', (CASE WHEN f_problem_text              = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_question_text', 'on',  (CASE WHEN f_question_text             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_question_text', 'off', (CASE WHEN f_question_text             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_review_overlay', 'on',  (CASE WHEN f_review_overlay             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_review_overlay', 'off', (CASE WHEN f_review_overlay             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_brand_mention_in_text', 'on',  (CASE WHEN f_brand_mention_in_text   > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_brand_mention_in_text', 'off', (CASE WHEN f_brand_mention_in_text   = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_before_after_visual', 'on',  (CASE WHEN f_before_after_visual      > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_before_after_visual', 'off', (CASE WHEN f_before_after_visual      = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_blurry', 'on',  (CASE WHEN f_blurry                     > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_blurry', 'off', (CASE WHEN f_blurry                     = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_bright_colors', 'on',  (CASE WHEN f_bright_colors             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_bright_colors', 'off', (CASE WHEN f_bright_colors             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_celebrity_shown', 'on',  (CASE WHEN f_celebrity_shown             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_celebrity_shown', 'off', (CASE WHEN f_celebrity_shown             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_direct_gaze', 'on',  (CASE WHEN f_direct_gaze                > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_direct_gaze', 'off', (CASE WHEN f_direct_gaze                = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_emotional_expression', 'on',  (CASE WHEN f_emotional_expression      > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_emotional_expression', 'off', (CASE WHEN f_emotional_expression      = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_face_present', 'on',  (CASE WHEN f_face_present               > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_face_present', 'off', (CASE WHEN f_face_present               = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_graphic_effects', 'on',  (CASE WHEN f_graphic_effects            > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_graphic_effects', 'off', (CASE WHEN f_graphic_effects            = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_motion_cue', 'on',  (CASE WHEN f_motion_cue                 > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_motion_cue', 'off', (CASE WHEN f_motion_cue                 = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_multiple_subjects', 'on',  (CASE WHEN f_multiple_subjects        > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_multiple_subjects', 'off', (CASE WHEN f_multiple_subjects        = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_neutral_colors', 'on',  (CASE WHEN f_neutral_colors             > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_neutral_colors', 'off', (CASE WHEN f_neutral_colors             = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL

    SELECT 'f_poor_quality', 'on',  (CASE WHEN f_poor_quality               > 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base UNION ALL
    SELECT 'f_poor_quality', 'off', (CASE WHEN f_poor_quality               = 0 THEN 1.0 ELSE 0.0 END)::float, ${correlationMetric}${correlationMetric === 'spend' ? '' : ', spend'} FROM base
  ) AS z
  GROUP BY feature, level
),

/* ---- Categorical string features -> per-level correlations ---- */
vals_content_category  AS (SELECT DISTINCT f_content_category   AS val FROM base WHERE f_content_category   IS NOT NULL AND f_content_category   <> '' LIMIT 60),
vals_ad_type           AS (SELECT DISTINCT f_ad_type            AS val FROM base WHERE f_ad_type            IS NOT NULL AND f_ad_type            <> '' LIMIT 60),
vals_product_category  AS (SELECT DISTINCT f_product_category   AS val FROM base WHERE f_product_category   IS NOT NULL AND f_product_category   <> '' LIMIT 60),
vals_value_prop        AS (SELECT DISTINCT f_value_proposition  AS val FROM base WHERE f_value_proposition  IS NOT NULL AND f_value_proposition  <> '' LIMIT 60),
vals_t_age             AS (SELECT DISTINCT f_talent_age_range   AS val FROM base WHERE f_talent_age_range   IS NOT NULL AND f_talent_age_range   <> '' LIMIT 60),
vals_t_div             AS (SELECT DISTINCT f_talent_diversity   AS val FROM base WHERE f_talent_diversity   IS NOT NULL AND f_talent_diversity   <> '' LIMIT 60),
vals_t_gender          AS (SELECT DISTINCT f_talent_gender      AS val FROM base WHERE f_talent_gender      IS NOT NULL AND f_talent_gender      <> '' LIMIT 60),
vals_t_qty             AS (SELECT DISTINCT f_talent_quantity    AS val FROM base WHERE f_talent_quantity    IS NOT NULL AND f_talent_quantity    <> '' LIMIT 60),
vals_t_rel             AS (SELECT DISTINCT f_talent_relationship AS val FROM base WHERE f_talent_relationship IS NOT NULL AND f_talent_relationship <> '' LIMIT 60),
vals_t_type            AS (SELECT DISTINCT f_talent_type        AS val FROM base WHERE f_talent_type        IS NOT NULL AND f_talent_type        <> '' LIMIT 60),
vals_t_actions         AS (SELECT DISTINCT f_talent_actions     AS val FROM base WHERE f_talent_actions     IS NOT NULL AND f_talent_actions     <> '' LIMIT 60),
vals_cta_type          AS (SELECT DISTINCT f_call_to_action_type AS val FROM base WHERE f_call_to_action_type IS NOT NULL AND f_call_to_action_type <> '' LIMIT 60),
vals_price_display     AS (SELECT DISTINCT f_price_display      AS val FROM base WHERE f_price_display      IS NOT NULL AND f_price_display      <> '' LIMIT 60),
vals_promo_type        AS (SELECT DISTINCT f_promotion_type     AS val FROM base WHERE f_promotion_type     IS NOT NULL AND f_promotion_type     <> '' LIMIT 60),
vals_sp_type           AS (SELECT DISTINCT f_social_proof_type  AS val FROM base WHERE f_social_proof_type  IS NOT NULL AND f_social_proof_type  <> '' LIMIT 60),
vals_urgency_elem      AS (SELECT DISTINCT f_urgency_element    AS val FROM base WHERE f_urgency_element    IS NOT NULL AND f_urgency_element    <> '' LIMIT 60),
vals_text_align        AS (SELECT DISTINCT f_text_alignment     AS val FROM base WHERE f_text_alignment     IS NOT NULL AND f_text_alignment     <> '' LIMIT 60),
vals_text_bg           AS (SELECT DISTINCT f_text_background    AS val FROM base WHERE f_text_background    IS NOT NULL AND f_text_background    <> '' LIMIT 60),
vals_text_case         AS (SELECT DISTINCT f_text_case          AS val FROM base WHERE f_text_case          IS NOT NULL AND f_text_case          <> '' LIMIT 60),
vals_text_color        AS (SELECT DISTINCT f_text_color         AS val FROM base WHERE f_text_color         IS NOT NULL AND f_text_color         <> '' LIMIT 60),
vals_text_font         AS (SELECT DISTINCT f_text_font          AS val FROM base WHERE f_text_font          IS NOT NULL AND f_text_font          <> '' LIMIT 60),
vals_text_overlay_pres AS (SELECT DISTINCT f_text_overlay_presence AS val FROM base WHERE f_text_overlay_presence IS NOT NULL AND f_text_overlay_presence <> '' LIMIT 60),
vals_text_position     AS (SELECT DISTINCT f_text_position      AS val FROM base WHERE f_text_position      IS NOT NULL AND f_text_position      <> '' LIMIT 60),
vals_text_size         AS (SELECT DISTINCT f_text_size          AS val FROM base WHERE f_text_size          IS NOT NULL AND f_text_size          <> '' LIMIT 60),
vals_text_weight       AS (SELECT DISTINCT f_text_weight        AS val FROM base WHERE f_text_weight        IS NOT NULL AND f_text_weight        <> '' LIMIT 60),
vals_text_overlays     AS (SELECT DISTINCT f_text_overlays      AS val FROM base WHERE f_text_overlays      IS NOT NULL AND f_text_overlays      <> '' LIMIT 60),
vals_brand_elements    AS (SELECT DISTINCT f_brand_elements     AS val FROM base WHERE f_brand_elements     IS NOT NULL AND f_brand_elements     <> '' LIMIT 60),
vals_camera_work       AS (SELECT DISTINCT f_camera_work        AS val FROM base WHERE f_camera_work        IS NOT NULL AND f_camera_work        <> '' LIMIT 60),
vals_dominant_color    AS (SELECT DISTINCT f_dominant_color     AS val FROM base WHERE f_dominant_color     IS NOT NULL AND f_dominant_color     <> '' LIMIT 60),
vals_graphics_effects  AS (SELECT DISTINCT f_graphics_or_effects AS val FROM base WHERE f_graphics_or_effects IS NOT NULL AND f_graphics_or_effects <> '' LIMIT 60),
vals_key_moments       AS (SELECT DISTINCT f_key_moments        AS val FROM base WHERE f_key_moments        IS NOT NULL AND f_key_moments        <> '' LIMIT 60),
vals_lighting          AS (SELECT DISTINCT f_lighting           AS val FROM base WHERE f_lighting           IS NOT NULL AND f_lighting           <> '' LIMIT 60),
vals_logo_position     AS (SELECT DISTINCT f_logo_position      AS val FROM base WHERE f_logo_position      IS NOT NULL AND f_logo_position      <> '' LIMIT 60),
vals_person_position   AS (SELECT DISTINCT f_person_position    AS val FROM base WHERE f_person_position    IS NOT NULL AND f_person_position    <> '' LIMIT 60),
vals_product_position  AS (SELECT DISTINCT f_product_position   AS val FROM base WHERE f_product_position   IS NOT NULL AND f_product_position   <> '' LIMIT 60),
vals_product_present   AS (SELECT DISTINCT f_product_presentation AS val FROM base WHERE f_product_presentation IS NOT NULL AND f_product_presentation <> '' LIMIT 60),
vals_setting           AS (SELECT DISTINCT f_setting            AS val FROM base WHERE f_setting            IS NOT NULL AND f_setting            <> '' LIMIT 60),

corrs_cats AS (
    SELECT 'f_content_category' AS feature, v.val AS level,
           corr( CASE WHEN b.f_content_category = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric} ) AS r,
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_content_category = v.val) AS avg_${correlationMetric},
           SUM(DISTINCT CASE WHEN b.f_content_category = v.val THEN b.spend END) AS total_spend
    FROM base b CROSS JOIN vals_content_category v
    GROUP BY v.val

  UNION ALL SELECT 'f_ad_type', v.val,
           corr( CASE WHEN b.f_ad_type = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric} ),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_ad_type = v.val),
           SUM(b.spend) FILTER (WHERE b.f_ad_type = v.val)
    FROM base b CROSS JOIN vals_ad_type v
    GROUP BY v.val

  UNION ALL SELECT 'f_product_category', v.val,
           corr( CASE WHEN b.f_product_category = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_product_category = v.val),
           SUM(b.spend) FILTER (WHERE b.f_product_category = v.val)
    FROM base b CROSS JOIN vals_product_category v
    GROUP BY v.val

  UNION ALL SELECT 'f_value_proposition', v.val,
           corr( CASE WHEN b.f_value_proposition = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_value_proposition = v.val),
           SUM(b.spend) FILTER (WHERE b.f_value_proposition = v.val)
    FROM base b CROSS JOIN vals_value_prop v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_age_range', v.val,
           corr( CASE WHEN b.f_talent_age_range = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_age_range = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_age_range = v.val)
    FROM base b CROSS JOIN vals_t_age v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_diversity', v.val,
           corr( CASE WHEN b.f_talent_diversity = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_diversity = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_diversity = v.val)
    FROM base b CROSS JOIN vals_t_div v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_gender', v.val,
           corr( CASE WHEN b.f_talent_gender = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_gender = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_gender = v.val)
    FROM base b CROSS JOIN vals_t_gender v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_quantity', v.val,
           corr( CASE WHEN b.f_talent_quantity = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_quantity = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_quantity = v.val)
    FROM base b CROSS JOIN vals_t_qty v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_relationship', v.val,
           corr( CASE WHEN b.f_talent_relationship = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_relationship = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_relationship = v.val)
    FROM base b CROSS JOIN vals_t_rel v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_type', v.val,
           corr( CASE WHEN b.f_talent_type = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_type = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_type = v.val)
    FROM base b CROSS JOIN vals_t_type v
    GROUP BY v.val

  UNION ALL SELECT 'f_talent_actions', v.val,
           corr( CASE WHEN b.f_talent_actions = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_talent_actions = v.val),
           SUM(b.spend) FILTER (WHERE b.f_talent_actions = v.val)
    FROM base b CROSS JOIN vals_t_actions v
    GROUP BY v.val

  UNION ALL SELECT 'f_call_to_action_type', v.val,
           corr( CASE WHEN b.f_call_to_action_type = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_call_to_action_type = v.val),
           SUM(b.spend) FILTER (WHERE b.f_call_to_action_type = v.val)
    FROM base b CROSS JOIN vals_cta_type v
    GROUP BY v.val

  UNION ALL SELECT 'f_price_display', v.val,
           corr( CASE WHEN b.f_price_display = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_price_display = v.val),
           SUM(b.spend) FILTER (WHERE b.f_price_display = v.val)
    FROM base b CROSS JOIN vals_price_display v
    GROUP BY v.val

  UNION ALL SELECT 'f_promotion_type', v.val,
           corr( CASE WHEN b.f_promotion_type = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_promotion_type = v.val),
           SUM(b.spend) FILTER (WHERE b.f_promotion_type = v.val)
    FROM base b CROSS JOIN vals_promo_type v
    GROUP BY v.val

  UNION ALL SELECT 'f_social_proof_type', v.val,
           corr( CASE WHEN b.f_social_proof_type = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_social_proof_type = v.val),
           SUM(b.spend) FILTER (WHERE b.f_social_proof_type = v.val)
    FROM base b CROSS JOIN vals_sp_type v
    GROUP BY v.val

  UNION ALL SELECT 'f_urgency_element', v.val,
           corr( CASE WHEN b.f_urgency_element = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_urgency_element = v.val),
           SUM(b.spend) FILTER (WHERE b.f_urgency_element = v.val)
    FROM base b CROSS JOIN vals_urgency_elem v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_alignment', v.val,
           corr( CASE WHEN b.f_text_alignment = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_alignment = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_alignment = v.val)
    FROM base b CROSS JOIN vals_text_align v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_background', v.val,
           corr( CASE WHEN b.f_text_background = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_background = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_background = v.val)
    FROM base b CROSS JOIN vals_text_bg v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_case', v.val,
           corr( CASE WHEN b.f_text_case = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_case = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_case = v.val)
    FROM base b CROSS JOIN vals_text_case v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_color', v.val,
           corr( CASE WHEN b.f_text_color = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_color = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_color = v.val)
    FROM base b CROSS JOIN vals_text_color v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_font', v.val,
           corr( CASE WHEN b.f_text_font = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_font = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_font = v.val)
    FROM base b CROSS JOIN vals_text_font v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_overlay_presence', v.val,
           corr( CASE WHEN b.f_text_overlay_presence = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_overlay_presence = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_overlay_presence = v.val)
    FROM base b CROSS JOIN vals_text_overlay_pres v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_position', v.val,
           corr( CASE WHEN b.f_text_position = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_position = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_position = v.val)
    FROM base b CROSS JOIN vals_text_position v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_size', v.val,
           corr( CASE WHEN b.f_text_size = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_size = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_size = v.val)
    FROM base b CROSS JOIN vals_text_size v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_weight', v.val,
           corr( CASE WHEN b.f_text_weight = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_weight = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_weight = v.val)
    FROM base b CROSS JOIN vals_text_weight v
    GROUP BY v.val

  UNION ALL SELECT 'f_text_overlays', v.val,
           corr( CASE WHEN b.f_text_overlays = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_text_overlays = v.val),
           SUM(b.spend) FILTER (WHERE b.f_text_overlays = v.val)
    FROM base b CROSS JOIN vals_text_overlays v
    GROUP BY v.val

  UNION ALL SELECT 'f_brand_elements', v.val,
           corr( CASE WHEN b.f_brand_elements = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_brand_elements = v.val),
           SUM(b.spend) FILTER (WHERE b.f_brand_elements = v.val)
    FROM base b CROSS JOIN vals_brand_elements v
    GROUP BY v.val

  UNION ALL SELECT 'f_camera_work', v.val,
           corr( CASE WHEN b.f_camera_work = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_camera_work = v.val),
           SUM(b.spend) FILTER (WHERE b.f_camera_work = v.val)
    FROM base b CROSS JOIN vals_camera_work v
    GROUP BY v.val

  UNION ALL SELECT 'f_dominant_color', v.val,
           corr( CASE WHEN b.f_dominant_color = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_dominant_color = v.val),
           SUM(b.spend) FILTER (WHERE b.f_dominant_color = v.val)
    FROM base b CROSS JOIN vals_dominant_color v
    GROUP BY v.val

  UNION ALL SELECT 'f_graphics_or_effects', v.val,
           corr( CASE WHEN b.f_graphics_or_effects = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_graphics_or_effects = v.val),
           SUM(b.spend) FILTER (WHERE b.f_graphics_or_effects = v.val)
    FROM base b CROSS JOIN vals_graphics_effects v
    GROUP BY v.val

  UNION ALL SELECT 'f_key_moments', v.val,
           corr( CASE WHEN b.f_key_moments = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_key_moments = v.val),
           SUM(b.spend) FILTER (WHERE b.f_key_moments = v.val)
    FROM base b CROSS JOIN vals_key_moments v
    GROUP BY v.val

  UNION ALL SELECT 'f_lighting', v.val,
           corr( CASE WHEN b.f_lighting = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_lighting = v.val),
           SUM(b.spend) FILTER (WHERE b.f_lighting = v.val)
    FROM base b CROSS JOIN vals_lighting v
    GROUP BY v.val

  UNION ALL SELECT 'f_logo_position', v.val,
           corr( CASE WHEN b.f_logo_position = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_logo_position = v.val),
           SUM(b.spend) FILTER (WHERE b.f_logo_position = v.val)
    FROM base b CROSS JOIN vals_logo_position v
    GROUP BY v.val

  UNION ALL SELECT 'f_person_position', v.val,
           corr( CASE WHEN b.f_person_position = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_person_position = v.val),
           SUM(b.spend) FILTER (WHERE b.f_person_position = v.val)
    FROM base b CROSS JOIN vals_person_position v
    GROUP BY v.val

  UNION ALL SELECT 'f_product_position', v.val,
           corr( CASE WHEN b.f_product_position = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_product_position = v.val),
           SUM(b.spend) FILTER (WHERE b.f_product_position = v.val)
    FROM base b CROSS JOIN vals_product_position v
    GROUP BY v.val

  UNION ALL SELECT 'f_product_presentation', v.val,
           corr( CASE WHEN b.f_product_presentation = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_product_presentation = v.val),
           SUM(b.spend) FILTER (WHERE b.f_product_presentation = v.val)
    FROM base b CROSS JOIN vals_product_present v
    GROUP BY v.val

  UNION ALL SELECT 'f_setting', v.val,
           corr( CASE WHEN b.f_setting = v.val THEN 1.0 ELSE 0.0 END, b.${correlationMetric}),
           AVG(b.${correlationMetric}) FILTER (WHERE b.f_setting = v.val),
           SUM(b.spend) FILTER (WHERE b.f_setting = v.val)
    FROM base b CROSS JOIN vals_setting v
    GROUP BY v.val
),

/* ---- Numeric image features (single row per feature) ---- */
corrs_numeric AS (
  SELECT 'f_char_count' AS feature, 'numeric' AS level,
         corr(f_char_count::float, ${correlationMetric}) AS r,
         AVG(${correlationMetric}) FILTER (WHERE f_char_count IS NOT NULL) AS avg_${correlationMetric},
         SUM(spend) FILTER (WHERE f_char_count IS NOT NULL) AS total_spend
  FROM base

  UNION ALL SELECT 'f_exclamation_count','numeric', corr(f_exclamation_count::float, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_exclamation_count IS NOT NULL),
         SUM(spend) FILTER (WHERE f_exclamation_count IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_readability_score','numeric', corr(f_readability_score, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_readability_score IS NOT NULL),
         SUM(spend) FILTER (WHERE f_readability_score IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_sentiment_score','numeric', corr(f_sentiment_score, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_sentiment_score IS NOT NULL),
         SUM(spend) FILTER (WHERE f_sentiment_score IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_text_area_ratio','numeric', corr(f_text_area_ratio, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_text_area_ratio IS NOT NULL),
         SUM(spend) FILTER (WHERE f_text_area_ratio IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_text_contrast_ratio','numeric', corr(f_text_contrast_ratio, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_text_contrast_ratio IS NOT NULL),
         SUM(spend) FILTER (WHERE f_text_contrast_ratio IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_word_count','numeric', corr(f_word_count::float, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_word_count IS NOT NULL),
         SUM(spend) FILTER (WHERE f_word_count IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_brightness_mean','numeric', corr(f_brightness_mean, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_brightness_mean IS NOT NULL),
         SUM(spend) FILTER (WHERE f_brightness_mean IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_colorfulness_score','numeric', corr(f_colorfulness_score, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_colorfulness_score IS NOT NULL),
         SUM(spend) FILTER (WHERE f_colorfulness_score IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_face_area_ratio','numeric', corr(f_face_area_ratio, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_face_area_ratio IS NOT NULL),
         SUM(spend) FILTER (WHERE f_face_area_ratio IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_face_count','numeric', corr(f_face_count::float, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_face_count IS NOT NULL),
         SUM(spend) FILTER (WHERE f_face_count IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_logo_area_ratio','numeric', corr(f_logo_area_ratio, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_logo_area_ratio IS NOT NULL),
         SUM(spend) FILTER (WHERE f_logo_area_ratio IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_object_count','numeric', corr(f_object_count::float, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_object_count IS NOT NULL),
         SUM(spend) FILTER (WHERE f_object_count IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_product_size_ratio','numeric', corr(f_product_size_ratio, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_product_size_ratio IS NOT NULL),
         SUM(spend) FILTER (WHERE f_product_size_ratio IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_smile_score','numeric', corr(f_smile_score, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_smile_score IS NOT NULL),
         SUM(spend) FILTER (WHERE f_smile_score IS NOT NULL)
  FROM base

  UNION ALL SELECT 'f_visual_clutter_score','numeric', corr(f_visual_clutter_score, ${correlationMetric}),
         AVG(${correlationMetric}) FILTER (WHERE f_visual_clutter_score IS NOT NULL),
         SUM(spend) FILTER (WHERE f_visual_clutter_score IS NOT NULL)
  FROM base
)

SELECT
  feature,
  level,
  r AS correlation,
  CASE WHEN r >= 0 THEN 'positive' ELSE 'negative' END AS direction,
  avg_${correlationMetric},
  total_spend
FROM (
  SELECT * FROM corrs_flags
  UNION ALL
  SELECT * FROM corrs_cats
  UNION ALL
  SELECT * FROM corrs_numeric
) z
WHERE r IS NOT NULL
ORDER BY ABS(r) DESC
LIMIT 500`;

export const getVideoCorrelationQuery = (accountId, startDate = null, endDate = null, adNameFilter = null, selectedRange = 7, minSpendThreshold = 100, correlationMetric = 'roas') => `WITH perf AS (
  SELECT
    a.raw_ad_id,
    a.raw_account_id,
    CASE WHEN SUM(d.spend) > 0 THEN SUM(d.purchase_value)::float / SUM(d.spend)::float ELSE 0 END AS roas,
    SUM(d.spend)::float AS spend,
    SUM(d.purchase_value)::float AS revenue,
    CASE WHEN SUM(d.impressions) > 0 THEN (SUM(d.clicks)::float / SUM(d.impressions)::float) * 100 ELSE 0 END AS ctr
  FROM t_ad a
  JOIN t_ad_daily_performance d
    ON d.raw_ad_id = a.raw_ad_id
  WHERE a.raw_account_id = '${accountId}'
    ${startDate && endDate 
      ? `AND d.date >= ${startDate} AND d.date <= ${endDate}`
      : `AND d.date >= CURRENT_DATE - INTERVAL '${selectedRange} days'`}
${buildAdNameFilterClause(adNameFilter)}
  GROUP BY a.raw_ad_id, a.raw_account_id
  HAVING SUM(d.impressions) >= 100 
    AND SUM(d.spend) >= ${minSpendThreshold}
),
base AS (
  SELECT
    v.*,
    p.roas,
    p.spend,
    p.revenue,
    p.ctr
  FROM t_ad_video_labelings v
  JOIN t_ad a ON a.asset_id = v.raw_asset_id
  JOIN perf p ON p.raw_ad_id = a.raw_ad_id
  WHERE v.clip_sno = 1
    AND p.roas IS NOT NULL
),

flags_expanded AS (
  SELECT
    f.feature,
    lv.level,
    CASE WHEN lv.level = 'on'  THEN f.ind_on
         ELSE 1.0 - f.ind_on
    END AS indicator,
    b.${correlationMetric}${correlationMetric === 'spend' ? '' : ', b.spend'}
  FROM base b
  CROSS JOIN LATERAL (
    VALUES
      ('cf_asmr_sound_effects',                 (b.cf_asmr_sound_effects                 > 0)::int::float),
      ('cf_captions_and_voiceover_match',       (b.cf_captions_and_voiceover_match       > 0)::int::float),
      ('cf_music_playing',                      (b.cf_music_playing                      > 0)::int::float),
      ('cf_silence',                            (b.cf_silence                            > 0)::int::float),
      ('cf_voiceover',                          (b.cf_voiceover                          > 0)::int::float),
      ('cf_brand_mentioned_in_captions',        (b.cf_brand_mentioned_in_captions        > 0)::int::float),
      ('cf_problem_statement',                  (b.cf_problem_statement                  > 0)::int::float),
      ('cf_question',                           (b.cf_question                           > 0)::int::float),
      ('cf_curiosity_gap',                      (b.cf_curiosity_gap                      > 0)::int::float),
      ('cf_animation',                          (b.cf_animation                          > 0)::int::float),
      ('cf_before_after_benefits_demonstrated', (b.cf_before_after_benefits_demonstrated > 0)::int::float),
      ('cf_blurry_out_of_focus',                (b.cf_blurry_out_of_focus                > 0)::int::float),
      ('cf_bright_colors',                      (b.cf_bright_colors                      > 0)::int::float),
      ('cf_celebrity_shown',                    (b.cf_celebrity_shown                    > 0)::int::float),
      ('cf_creator_face_close_up',              (b.cf_creator_face_close_up              > 0)::int::float),
      ('cf_dynamic_motion',                     (b.cf_dynamic_motion                     > 0)::int::float),
      ('cf_emojis_used',                        (b.cf_emojis_used                        > 0)::int::float),
      ('cf_emotional_reaction',                 (b.cf_emotional_reaction                 > 0)::int::float),
      ('cf_media_split_screen_horizontal',      (b.cf_media_split_screen_horizontal      > 0)::int::float),
      ('cf_media_split_screen_vertical',        (b.cf_media_split_screen_vertical        > 0)::int::float),
      ('cf_multiple_creator_shown',             (b.cf_multiple_creator_shown             > 0)::int::float),
      ('cf_neutral_colors',                     (b.cf_neutral_colors                     > 0)::int::float),
      ('cf_online_review_screenshot',           (b.cf_online_review_screenshot           > 0)::int::float),
      ('cf_person_speaking_to_camera',          (b.cf_person_speaking_to_camera          > 0)::int::float),
      ('cf_poor_lighting',                      (b.cf_poor_lighting                      > 0)::int::float),
      ('cf_product_demonstrated',               (b.cf_product_demonstrated               > 0)::int::float),
      ('cf_professional_videography',           (b.cf_professional_videography           > 0)::int::float),
      ('cf_tiktok_comment',                     (b.cf_tiktok_comment                     > 0)::int::float),
      ('cf_transition_effects',                 (b.cf_transition_effects                 > 0)::int::float),
      ('cf_ugc_amateur_videography',            (b.cf_ugc_amateur_videography            > 0)::int::float)
  ) AS f(feature, ind_on)
  CROSS JOIN LATERAL (VALUES ('on'), ('off')) lv(level)
),
corrs_flags AS (
  SELECT
    feature,
    level,
    corr(indicator, ${correlationMetric}) AS r,
    AVG(${correlationMetric}) FILTER (WHERE level = 'on' AND indicator = 1.0) AS avg_${correlationMetric},
    SUM(DISTINCT CASE WHEN level = 'on' AND indicator = 1.0 THEN spend END) AS total_spend
  FROM flags_expanded
  GROUP BY feature, level
),

cat_pairs AS (
  SELECT
    b.${correlationMetric}${correlationMetric === 'spend' ? '' : ', b.spend'}, c.feature, c.row_val
  FROM base b
  CROSS JOIN LATERAL (
    VALUES
      ('cf_audio_quality',        b.cf_audio_quality),
      ('cf_audio_volume',         b.cf_audio_volume),
      ('cf_background_noise',     b.cf_background_noise),
      ('cf_speaking_pace',        b.cf_speaking_pace),
      ('cf_voice_accent',         b.cf_voice_accent),
      ('cf_voice_age',            b.cf_voice_age),
      ('cf_voice_gender',         b.cf_voice_gender),
      ('cf_voice_presence',       b.cf_voice_presence),
      ('cf_voice_tone',           b.cf_voice_tone),
      ('cf_talent_age_range',     b.cf_talent_age_range),
      ('cf_talent_diversity',     b.cf_talent_diversity),
      ('cf_talent_gender',        b.cf_talent_gender),
      ('cf_talent_quantity',      b.cf_talent_quantity),
      ('cf_talent_relationship',  b.cf_talent_relationship),
      ('cf_talent_type',          b.cf_talent_type),
      ('cf_talent_actions',       b.cf_talent_actions),
      ('cf_music_genre',          b.cf_music_genre),
      ('cf_music_mood',           b.cf_music_mood),
      ('cf_music_presence',       b.cf_music_presence),
      ('cf_music_tempo',          b.cf_music_tempo),
      ('cf_music_volume',         b.cf_music_volume),
      ('cf_sound_effects',        b.cf_sound_effects),
      ('cf_call_to_action_type',  b.cf_call_to_action_type),
      ('cf_price_display',        b.cf_price_display),
      ('cf_promotion_type',       b.cf_promotion_type),
      ('cf_social_proof_type',    b.cf_social_proof_type),
      ('cf_urgency_element',      b.cf_urgency_element),
      ('cf_text_alignment',       b.cf_text_alignment),
      ('cf_text_animation',       b.cf_text_animation),
      ('cf_text_background',      b.cf_text_background),
      ('cf_text_case',            b.cf_text_case),
      ('cf_text_color',           b.cf_text_color),
      ('cf_text_font',            b.cf_text_font),
      ('cf_text_overlay_presence',b.cf_text_overlay_presence),
      ('cf_text_position',        b.cf_text_position),
      ('cf_text_size',            b.cf_text_size),
      ('cf_text_weight',          b.cf_text_weight),
      ('cf_text_overlays',        b.cf_text_overlays),
      ('cf_brand_elements',       b.cf_brand_elements),
      ('cf_camera_work',          b.cf_camera_work),
      ('cf_content_category',     b.cf_content_category),
      ('cf_dominant_color',       b.cf_dominant_color),
      ('cf_graphics_or_effects',  b.cf_graphics_or_effects),
      ('cf_key_moments',          b.cf_key_moments),
      ('cf_lighting',             b.cf_lighting),
      ('cf_logo_position',        b.cf_logo_position),
      ('cf_person_position',      b.cf_person_position),
      ('cf_product_position',     b.cf_product_position),
      ('cf_product_presentation', b.cf_product_presentation),
      ('cf_setting',              b.cf_setting),
      ('cf_transitions',          b.cf_transitions)
  ) AS c(feature, row_val)
),
cat_levels AS (
  SELECT DISTINCT feature, row_val AS level
  FROM cat_pairs
  WHERE row_val IS NOT NULL AND row_val <> ''
),
corrs_cats AS (
  SELECT
    cl.feature,
    cl.level,
    corr( CASE WHEN cp.row_val = cl.level THEN 1.0 ELSE 0.0 END, cp.${correlationMetric} ) AS r,
    AVG(cp.${correlationMetric}) FILTER (WHERE cp.row_val = cl.level) AS avg_${correlationMetric},
    SUM(DISTINCT CASE WHEN cp.row_val = cl.level THEN cp.spend END) AS total_spend
  FROM cat_levels cl
  JOIN cat_pairs  cp
    ON cp.feature = cl.feature
  GROUP BY cl.feature, cl.level
),

all_corrs AS (
  SELECT * FROM corrs_flags
  UNION ALL
  SELECT * FROM corrs_cats
)
SELECT
  feature,
  level,
  r AS correlation,
  CASE WHEN r >= 0 THEN 'positive' ELSE 'negative' END AS direction,
  avg_${correlationMetric},
  total_spend
FROM all_corrs
WHERE r IS NOT NULL
ORDER BY ABS(r) DESC
LIMIT 500`;
