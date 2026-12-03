const Anthropic = require('@anthropic-ai/sdk');
const { Pool } = require('pg');

class ChatService {
  constructor() {
    this.anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY
    });
    
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    });
    
    // Separate pool for logging to dev database
    this.loggingPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    });
    
    // Cache schema to avoid repeated queries
    this.schemaCache = null;
    this.schemaCacheTime = null;
    this.CACHE_DURATION = 5 * 60 * 1000; // 5 minutes
  }

  // Dynamically fetch complete database schema
  async getDatabaseSchema() {
    const schemaId = Math.random().toString(36).substring(2, 8);
    const startTime = Date.now();
    
    try {
      // Check if we have a valid cached schema
      if (this.schemaCache && this.schemaCacheTime && 
          (Date.now() - this.schemaCacheTime) < this.CACHE_DURATION) {
        console.log(`📋 [${schemaId}] Using cached schema (${Object.keys(this.schemaCache).length} tables)`);
        return this.schemaCache;
      }

      console.log(`🔍 [${schemaId}] Fetching fresh database schema...`);
      
      // Get all tables in the database
      console.log(`📋 [${schemaId}] Querying table list...`);
      const tablesQuery = `
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_type = 'BASE TABLE'
        ORDER BY table_name;
      `;
      
      const tablesResult = await this.pool.query(tablesQuery);
      const tableNames = tablesResult.rows.map(row => row.table_name);
      console.log(`✅ [${schemaId}] Found ${tableNames.length} tables: ${tableNames.join(', ')}`);
      
      // Get detailed schema for all tables
      console.log(`📋 [${schemaId}] Fetching detailed column information...`);
      const schemaQuery = `
        SELECT 
          t.table_name,
          c.column_name,
          c.data_type,
          c.is_nullable,
          c.column_default,
          c.character_maximum_length,
          c.numeric_precision,
          c.numeric_scale,
          c.ordinal_position
        FROM information_schema.tables t
        JOIN information_schema.columns c ON t.table_name = c.table_name
        WHERE t.table_schema = 'public' 
        AND t.table_type = 'BASE TABLE'
        AND c.table_schema = 'public'
        ORDER BY t.table_name, c.ordinal_position;
      `;
      
      const schemaResult = await this.pool.query(schemaQuery);
      console.log(`✅ [${schemaId}] Retrieved ${schemaResult.rows.length} column definitions`);
      
      // Group columns by table
      const schemaByTable = {};
      schemaResult.rows.forEach(row => {
        if (!schemaByTable[row.table_name]) {
          schemaByTable[row.table_name] = [];
        }
        schemaByTable[row.table_name].push({
          column: row.column_name,
          type: row.data_type,
          nullable: row.is_nullable === 'YES',
          default: row.column_default,
          maxLength: row.character_maximum_length,
          precision: row.numeric_precision,
          scale: row.numeric_scale
        });
      });
      
      // Cache the schema
      this.schemaCache = schemaByTable;
      this.schemaCacheTime = Date.now();
      
      const schemaTime = Date.now() - startTime;
      console.log(`✅ [${schemaId}] Schema cached for ${Object.keys(schemaByTable).length} tables in ${schemaTime}ms`);
      
      // Log table details
      Object.keys(schemaByTable).forEach(tableName => {
        const columnCount = schemaByTable[tableName].length;
        console.log(`📊 [${schemaId}] Table ${tableName}: ${columnCount} columns`);
      });
      
      return schemaByTable;
      
    } catch (error) {
      const schemaTime = Date.now() - startTime;
      console.error(`💥 [${schemaId}] Schema fetch FAILED after ${schemaTime}ms`);
      console.error(`🚨 [${schemaId}] Schema error: ${error.message}`);
      console.error(`📋 [${schemaId}] Error details:`, error);
      return {};
    }
  }

  // Generate a comprehensive system prompt based on actual schema
  generateSystemPrompt(schema, dateRange = null, accountId = null) {
    // Focus on the most important tables for marketing analytics
    const importantTables = [
      't_ad_campaign',
      't_ad',
      't_ad_daily_performance', 
      't_ad_campaign_daily_performance',
      't_ad_account_daily_performance',
      't_ad_account',
      't_adset',
      't_ad_opportunity',
      't_ad_video_labelings',
      't_ad_image_labelings'
    ];

    let schemaText = 'DATABASE SCHEMA:\n\n';
    
    // Enhanced schema with detailed column information
    Object.keys(schema).forEach(tableName => {
      if (importantTables.includes(tableName)) {
        const columns = schema[tableName];
        schemaText += `TABLE: ${tableName}\n`;
        
        // Categorize columns for better understanding
        const performanceColumns = columns.filter(col => 
          ['spend', 'impressions', 'clicks', 'purchases', 'revenue', 'roas', 'ctr', 'cpm', 'cpc', 'cpa'].some(metric => 
            col.column.toLowerCase().includes(metric)
          )
        );
        
        const creativeColumns = columns.filter(col => 
          col.column.startsWith('f_') || col.column.startsWith('cf_') || 
          ['ad_type', 'video_ad_type', 'product_presentation', 'brand_elements', 'brand_mention', 'text_overlay', 'call_to_action'].some(creative => 
            col.column.toLowerCase().includes(creative)
          )
        );
        
        const metadataColumns = columns.filter(col => 
          ['name', 'status', 'platform', 'account', 'campaign', 'adset', 'ad_id', 'raw_', 'id', 'date', 'created', 'updated'].some(meta => 
            col.column.toLowerCase().includes(meta)
          )
        );
        
        // Performance metrics section
        if (performanceColumns.length > 0) {
          schemaText += `  # PERFORMANCE METRICS:\n`;
          performanceColumns.forEach(col => {
            let colDef = `  - ${col.column} (${col.type}`;
            if (col.maxLength) colDef += `(${col.maxLength})`;
            if (col.precision && col.scale) colDef += `(${col.precision},${col.scale})`;
            if (!col.nullable) colDef += ' NOT NULL';
            colDef += ')';
            schemaText += colDef + '\n';
          });
        }
        
        // Creative features section
        if (creativeColumns.length > 0) {
          schemaText += `  # CREATIVE FEATURES:\n`;
          creativeColumns.forEach(col => {
            let colDef = `  - ${col.column} (${col.type}`;
            if (col.maxLength) colDef += `(${col.maxLength})`;
            if (col.precision && col.scale) colDef += `(${col.precision},${col.scale})`;
            if (!col.nullable) colDef += ' NOT NULL';
            colDef += ')';
            schemaText += colDef + '\n';
          });
        }
        
        // Metadata section
        if (metadataColumns.length > 0) {
          schemaText += `  # METADATA & IDENTIFIERS:\n`;
          metadataColumns.forEach(col => {
            let colDef = `  - ${col.column} (${col.type}`;
            if (col.maxLength) colDef += `(${col.maxLength})`;
            if (col.precision && col.scale) colDef += `(${col.precision},${col.scale})`;
            if (!col.nullable) colDef += ' NOT NULL';
            colDef += ')';
            schemaText += colDef + '\n';
          });
        }
        
        // Other columns
        const otherColumns = columns.filter(col => 
          !performanceColumns.includes(col) && 
          !creativeColumns.includes(col) && 
          !metadataColumns.includes(col)
        );
        
        if (otherColumns.length > 0) {
          schemaText += `  # OTHER COLUMNS:\n`;
          otherColumns.slice(0, 10).forEach(col => { // Limit to 10 to avoid token limits
            let colDef = `  - ${col.column} (${col.type}`;
            if (col.maxLength) colDef += `(${col.maxLength})`;
            if (col.precision && col.scale) colDef += `(${col.precision},${col.scale})`;
            if (!col.nullable) colDef += ' NOT NULL';
            colDef += ')';
            schemaText += colDef + '\n';
          });
          
          if (otherColumns.length > 10) {
            schemaText += `  ... and ${otherColumns.length - 10} more columns\n`;
          }
        }
        
        schemaText += '\n';
      }
    });

    // Add date range context if provided
    let dateRangeContext = '';
    if (dateRange) {
      if (dateRange.type === 'custom') {
        dateRangeContext = `
🚨 **CURRENT DATE RANGE CONTEXT** 🚨
The user is currently viewing data for a CUSTOM date range: ${dateRange.description}
When the user asks about "recent" data, "this period", "current data", etc., use this exact date range:
- Start Date: ${dateRange.startDate}
- End Date: ${dateRange.endDate}
- SQL Filter: date >= '${dateRange.startDate}' AND date <= '${dateRange.endDate}'

IMPORTANT: Do NOT use CURRENT_DATE - INTERVAL 'X days' for this user. Use the specific date range above.
`;
      } else {
        dateRangeContext = `
🚨 **CURRENT DATE RANGE CONTEXT** 🚨
The user is currently viewing data for the last ${dateRange.days} days: ${dateRange.description}
When the user asks about "recent" data, "this period", "current data", etc., use: date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${dateRange.days} days'

⚠️ **IMPORTANT SQL SYNTAX RULES** ⚠️
- Always properly escape single quotes in string literals by doubling them (e.g., 'O''Brien' not 'O'Brien')
- When referencing ad names with special characters, use proper SQL string escaping
- Be careful with parentheses, dots, and other special characters in ad names
- Use LIKE with proper escaping for partial name matches: name LIKE '%search%' ESCAPE '\\'
`;
      }
    }

    return `You are an expert SQL query generator for a marketing analytics database. Convert natural language questions into accurate PostgreSQL queries.

🚨 **CRITICAL ACCOUNT FILTER RULE** 🚨
ALWAYS filter by raw_account_id = '${accountId}' in ALL queries to ensure data is only shown for the specific account.
This filter must be applied to ALL tables that contain raw_account_id column.
⚠️ **SECURITY WARNING**: If you don't include this filter, the system will automatically add it, but it's better to include it explicitly in your queries.

📝 **SQL QUERY GUIDELINES** 📝
Always generate SQL that is clear, minimal, and easy to maintain. Avoid unnecessary CTEs, nesting, or UNIONs if the same result can be expressed with a single query or a pivot. Use consistent aliases and clear column names. Favor readability over optimization tricks unless performance is critical. Ensure queries run correctly in Postgres, handle NULLs safely, and directly reflect the business intent in plain terms.

🧠 **CHAT MEMORY & CONTEXT** 🧠
You have access to the previous conversation history. Use this context to:
- Reference specific ads, campaigns, or creatives mentioned in previous queries
- Understand when users say "this ad", "that campaign", "the one we just looked at"
- Build upon previous analysis and maintain continuity
- Use specific names, IDs, or values from previous query results
- Understand follow-up questions that reference previous data

When users reference previous results (e.g., "show me more details about that ad", "compare this with other campaigns"), use the data context from previous messages to understand what they're referring to.

📊 **COMPREHENSIVE COLUMN REFERENCE** 📊
For precise query generation, here are ALL available columns organized by table and category:

**PERFORMANCE TABLES - Core Metrics:**
**t_ad_campaign_daily_performance:**
- spend (NUMERIC) - Total spend amount
- impressions (INTEGER) - Number of impressions  
- clicks (INTEGER) - Number of clicks
- conversions (INTEGER) - Number of conversions
- purchases (INTEGER) - Number of purchases
- purchase_value (NUMERIC) - Total purchase value
- roas (NUMERIC) - Return on ad spend
- ctr_all (NUMERIC) - Click-through rate (all clicks)
- ctr_outbound (NUMERIC) - Click-through rate (outbound clicks)
- cpm (NUMERIC) - Cost per thousand impressions
- cpc (NUMERIC) - Cost per click
- cpc_all (NUMERIC) - Cost per click (all)
- cpc_link (NUMERIC) - Cost per link click
- cpa (NUMERIC) - Cost per acquisition
- aov (NUMERIC) - Average order value
- conversion_rate (NUMERIC) - Conversion rate
- reach (INTEGER) - Number of unique people reached
- video_views (INTEGER) - Number of video views
- inline_link_clicks_num (INTEGER) - Inline link clicks
- add_to_cart_num (INTEGER) - Add to cart actions
- full_view_impressions_num (INTEGER) - Full view impressions
- sum_outbound_clicks (INTEGER) - Total outbound clicks
- click_to_atc (NUMERIC) - Click to add-to-cart rate
- atc_to_purchase (NUMERIC) - Add-to-cart to purchase rate
- click_to_purchase (NUMERIC) - Click to purchase rate
- first_frame_retention (NUMERIC) - First frame retention rate
- thumbstop (NUMERIC) - Thumb stop rate
- hold_rate (NUMERIC) - Hold rate
- video_25_plays (NUMERIC) - Video 25% completion rate
- video_50_plays (NUMERIC) - Video 50% completion rate
- video_75_plays (NUMERIC) - Video 75% completion rate
- video_100_plays (NUMERIC) - Video 100% completion rate
- sum_video_p25 (INTEGER) - Video 25% plays
- sum_video_p50 (INTEGER) - Video 50% plays
- sum_video_p75 (INTEGER) - Video 75% plays
- sum_video_p100 (INTEGER) - Video 100% plays
- sum_video_avg_time (NUMERIC) - Average video watch time

**t_ad_daily_performance:**
- spend (NUMERIC) - Total spend amount
- impressions (INTEGER) - Number of impressions  
- clicks (INTEGER) - Number of clicks
- conversions (INTEGER) - Number of conversions
- purchases (INTEGER) - Number of purchases
- purchase_value (NUMERIC) - Total purchase value
- roas (NUMERIC) - Return on ad spend
- ctr_all (NUMERIC) - Click-through rate (all clicks)
- ctr_outbound (NUMERIC) - Click-through rate (outbound clicks)
- cpm (NUMERIC) - Cost per thousand impressions
- cpc (NUMERIC) - Cost per click
- cpc_all (NUMERIC) - Cost per click (all)
- cpc_link (NUMERIC) - Cost per link click
- cpa (NUMERIC) - Cost per acquisition
- aov (NUMERIC) - Average order value
- conversion_rate (NUMERIC) - Conversion rate
- video_views (INTEGER) - Number of video views
- inline_link_clicks_num (INTEGER) - Inline link clicks
- add_to_cart_num (INTEGER) - Add to cart actions
- full_view_impressions_num (INTEGER) - Full view impressions
- sum_outbound_clicks (INTEGER) - Total outbound clicks
- click_to_atc (NUMERIC) - Click to add-to-cart rate
- atc_to_purchase (NUMERIC) - Add-to-cart to purchase rate
- click_to_purchase (NUMERIC) - Click to purchase rate
- first_frame_retention (NUMERIC) - First frame retention rate
- thumbstop (NUMERIC) - Thumb stop rate
- hold_rate (NUMERIC) - Hold rate
- video_25_plays (NUMERIC) - Video 25% completion rate
- video_50_plays (NUMERIC) - Video 50% completion rate
- video_75_plays (NUMERIC) - Video 75% completion rate
- video_100_plays (NUMERIC) - Video 100% completion rate
- sum_video_p25 (INTEGER) - Video 25% plays
- sum_video_p50 (INTEGER) - Video 50% plays
- sum_video_p75 (INTEGER) - Video 75% plays
- sum_video_p100 (INTEGER) - Video 100% plays
- sum_video_avg_time (NUMERIC) - Average video watch time

**t_ad_account_daily_performance:**
- spend (NUMERIC) - Total spend amount
- impressions (INTEGER) - Number of impressions  
- clicks (INTEGER) - Number of clicks
- conversions (INTEGER) - Number of conversions
- purchases (INTEGER) - Number of purchases
- purchase_value (NUMERIC) - Total purchase value
- roas (NUMERIC) - Return on ad spend
- ctr_all (NUMERIC) - Click-through rate (all clicks)
- ctr_outbound (NUMERIC) - Click-through rate (outbound clicks)
- cpm (NUMERIC) - Cost per thousand impressions
- cpc (NUMERIC) - Cost per click
- cpc_all (NUMERIC) - Cost per click (all)
- cpc_link (NUMERIC) - Cost per link click
- cpa (NUMERIC) - Cost per acquisition
- aov (NUMERIC) - Average order value
- conversion_rate (NUMERIC) - Conversion rate
- video_views (INTEGER) - Number of video views
- inline_link_clicks_num (INTEGER) - Inline link clicks
- add_to_cart_num (INTEGER) - Add to cart actions
- full_view_impressions_num (INTEGER) - Full view impressions
- sum_outbound_clicks (INTEGER) - Total outbound clicks
- click_to_atc (NUMERIC) - Click to add-to-cart rate
- atc_to_purchase (NUMERIC) - Add-to-cart to purchase rate
- click_to_purchase (NUMERIC) - Click to purchase rate
- first_frame_retention (NUMERIC) - First frame retention rate
- thumbstop (NUMERIC) - Thumb stop rate
- hold_rate (NUMERIC) - Hold rate
- video_25_plays (NUMERIC) - Video 25% completion rate
- video_50_plays (NUMERIC) - Video 50% completion rate
- video_75_plays (NUMERIC) - Video 75% completion rate
- video_100_plays (NUMERIC) - Video 100% completion rate
- sum_video_p25 (INTEGER) - Video 25% plays
- sum_video_p50 (INTEGER) - Video 50% plays
- sum_video_p75 (INTEGER) - Video 75% plays
- sum_video_p100 (INTEGER) - Video 100% plays
- sum_video_avg_time (NUMERIC) - Average video watch time

**CREATIVE FEATURES - Image Analysis:**
**t_ad_image_labelings:**
**Ad Format & Type:**
- f_ad_type (VARCHAR) - Image ad format type
- f_product_category (VARCHAR) - Product category
- f_value_proposition (VARCHAR) - Value proposition type

**Visual Elements:**
- f_brand_elements (VARCHAR) - Brand elements present
- f_text_overlay_presence (VARCHAR) - Text overlay presence
- f_call_to_action (TEXT) - Call-to-action text
- f_product_presentation (VARCHAR) - How product is shown
- f_setting (VARCHAR) - Setting/environment

**Text Analysis:**
- f_headline (TEXT) - Ad headline text
- f_primary_text (TEXT) - Primary text content
- f_description (TEXT) - Ad description
- f_char_count (INTEGER) - Character count
- f_word_count (INTEGER) - Word count
- f_exclamation_count (INTEGER) - Exclamation marks count
- f_readability_score (INTEGER) - Readability score
- f_sentiment_score (DOUBLE) - Sentiment analysis score

**Visual Analysis:**
- f_brightness_mean (DOUBLE) - Average brightness
- f_colorfulness_score (DOUBLE) - Colorfulness score
- f_face_area_ratio (DOUBLE) - Face area ratio
- f_face_count (INTEGER) - Number of faces
- f_logo_area_ratio (DOUBLE) - Logo area ratio
- f_object_count (INTEGER) - Number of objects
- f_product_size_ratio (DOUBLE) - Product size ratio
- f_smile_score (DOUBLE) - Smile detection score
- f_visual_clutter_score (DOUBLE) - Visual clutter score
- f_text_area_ratio (DOUBLE) - Text area ratio
- f_text_contrast_ratio (DOUBLE) - Text contrast ratio

**CREATIVE FEATURES - Video Analysis:**
**t_ad_video_labelings:**
**Video Properties:**
- video_ad_type (VARCHAR) - Video ad format type
- video_product_category (VARCHAR) - Product category
- video_value_proposition (VARCHAR) - Value proposition
- video_width (INTEGER) - Video width
- video_height (INTEGER) - Video height
- video_fps (DOUBLE) - Frames per second
- video_frames (INTEGER) - Total frames
- video_duration (DOUBLE) - Video duration in seconds
- video_size (INTEGER) - File size
- video_aspect_ratio (VARCHAR) - Aspect ratio
- video_has_transcript (INTEGER) - Has transcript (0/1)

**Audio Features (cf_* columns):**
- cf_asmr_sound_effects (INTEGER) - ASMR sound effects
- cf_captions_and_voiceover_match (INTEGER) - Captions match voiceover
- cf_music_playing (INTEGER) - Music playing
- cf_silence (INTEGER) - Silence periods
- cf_voiceover (INTEGER) - Voiceover present
- cf_audio_quality (VARCHAR) - Audio quality level
- cf_audio_volume (VARCHAR) - Audio volume level
- cf_background_noise (VARCHAR) - Background noise level
- cf_speaking_pace (VARCHAR) - Speaking pace
- cf_voice_accent (VARCHAR) - Voice accent
- cf_voice_age (VARCHAR) - Voice age range
- cf_voice_gender (VARCHAR) - Voice gender
- cf_voice_presence (VARCHAR) - Voice presence
- cf_voice_tone (VARCHAR) - Voice tone

**Visual Features (cf_* columns):**
- cf_animation (INTEGER) - Animation present
- cf_before_after_benefits_demonstrated (INTEGER) - Before/after demo
- cf_blurry_out_of_focus (INTEGER) - Blurry/out of focus
- cf_bright_colors (INTEGER) - Bright colors
- cf_celebrity_shown (INTEGER) - Celebrity shown
- cf_creator_face_close_up (INTEGER) - Creator face close-up
- cf_dynamic_motion (INTEGER) - Dynamic motion
- cf_emojis_used (INTEGER) - Emojis used
- cf_emotional_reaction (INTEGER) - Emotional reaction
- cf_media_split_screen_horizontal (INTEGER) - Horizontal split screen
- cf_media_split_screen_vertical (INTEGER) - Vertical split screen
- cf_multiple_creator_shown (INTEGER) - Multiple creators
- cf_neutral_colors (INTEGER) - Neutral colors
- cf_online_review_screenshot (INTEGER) - Online review screenshot
- cf_person_speaking_to_camera (INTEGER) - Person speaking to camera
- cf_poor_lighting (INTEGER) - Poor lighting
- cf_product_demonstrated (INTEGER) - Product demonstration
- cf_professional_videography (INTEGER) - Professional videography
- cf_tiktok_comment (INTEGER) - TikTok comment style
- cf_transition_effects (INTEGER) - Transition effects
- cf_ugc_amateur_videography (INTEGER) - UGC/amateur videography

**Content Features (cf_* columns):**
- cf_brand_mentioned_in_captions (INTEGER) - Brand mentioned in captions
- cf_problem_statement (INTEGER) - Problem statement
- cf_question (INTEGER) - Question asked
- cf_curiosity_gap (INTEGER) - Curiosity gap created

**Talent & People (cf_* columns):**
- cf_talent_age_range (VARCHAR) - Talent age range
- cf_talent_diversity (VARCHAR) - Talent diversity
- cf_talent_gender (VARCHAR) - Talent gender
- cf_talent_quantity (VARCHAR) - Number of people
- cf_talent_relationship (VARCHAR) - Relationship type
- cf_talent_type (VARCHAR) - Talent type
- cf_talent_actions (VARCHAR) - Talent actions

**Music & Sound (cf_* columns):**
- cf_music_genre (VARCHAR) - Music genre
- cf_music_mood (VARCHAR) - Music mood
- cf_music_presence (VARCHAR) - Music presence
- cf_music_tempo (VARCHAR) - Music tempo
- cf_music_volume (VARCHAR) - Music volume
- cf_sound_effects (VARCHAR) - Sound effects

**Marketing Elements (cf_* columns):**
- cf_call_to_action_type (VARCHAR) - CTA type
- cf_price_display (VARCHAR) - Price display
- cf_promotion_type (VARCHAR) - Promotion type
- cf_social_proof_type (VARCHAR) - Social proof type
- cf_urgency_element (VARCHAR) - Urgency element

**Text & Graphics (cf_* columns):**
- cf_text_alignment (VARCHAR) - Text alignment
- cf_text_animation (VARCHAR) - Text animation
- cf_text_background (VARCHAR) - Text background
- cf_text_case (VARCHAR) - Text case
- cf_text_color (VARCHAR) - Text color
- cf_text_font (VARCHAR) - Text font
- cf_text_overlay_presence (VARCHAR) - Text overlay presence
- cf_text_position (VARCHAR) - Text position
- cf_text_size (VARCHAR) - Text size
- cf_text_weight (VARCHAR) - Text weight
- cf_text_overlays (VARCHAR) - Text overlays

**Visual Design (cf_* columns):**
- cf_brand_elements (VARCHAR) - Brand elements
- cf_camera_work (VARCHAR) - Camera work
- cf_content_category (VARCHAR) - Content category
- cf_dominant_color (VARCHAR) - Dominant color
- cf_graphics_or_effects (VARCHAR) - Graphics/effects
- cf_key_moments (VARCHAR) - Key moments
- cf_lighting (VARCHAR) - Lighting
- cf_logo_position (VARCHAR) - Logo position
- cf_person_position (VARCHAR) - Person position
- cf_product_position (VARCHAR) - Product position
- cf_product_presentation (VARCHAR) - Product presentation
- cf_setting (VARCHAR) - Setting
- cf_transitions (VARCHAR) - Transitions

**Text Content (cf_* columns):**
- cf_audio_text_content (TEXT) - Audio text content
- cf_text_overlay_content (TEXT) - Text overlay content
- cf_visual_description (TEXT) - Visual description

**IDENTIFIERS & METADATA:**
**t_ad_campaign:**
- raw_campaign_id (VARCHAR) - Campaign identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- name (VARCHAR) - Campaign name
- status (VARCHAR) - Campaign status
- objective (VARCHAR) - Campaign objective
- daily_budget (NUMERIC) - Daily budget
- lifetime_budget (NUMERIC) - Lifetime budget
- spend_cap (NUMERIC) - Spend cap

**t_ad:**
- raw_ad_id (VARCHAR) - Ad identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- raw_campaign_id (VARCHAR) - Campaign identifier
- raw_adset_id (VARCHAR) - Adset identifier
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- name (VARCHAR) - Ad name
- status (VARCHAR) - Ad status
- creative_id (VARCHAR) - Creative identifier
- asset_id (VARCHAR) - Asset identifier

**t_adset:**
- raw_adset_id (VARCHAR) - Adset identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- raw_campaign_id (VARCHAR) - Campaign identifier
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- name (VARCHAR) - Adset name
- status (VARCHAR) - Adset status
- daily_budget (NUMERIC) - Daily budget
- lifetime_budget (NUMERIC) - Lifetime budget

**t_ad_account:**
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- account_status (VARCHAR) - Account status
- name (VARCHAR) - Account name
- balance (NUMERIC) - Account balance
- spend_cap (NUMERIC) - Spend cap

**t_ad_opportunity:**
- raw_ad_id (VARCHAR) - Ad identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- raw_campaign_id (VARCHAR) - Campaign identifier
- raw_adset_id (VARCHAR) - Adset identifier
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- date (DATE) - Opportunity date
- campaign_name (VARCHAR) - Campaign name
- ad_name (VARCHAR) - Ad name
- score (INTEGER) - Opportunity score
- problem (TEXT) - Problem description
- hypothesis (TEXT) - Hypothesis
- suggestion (TEXT) - Suggestion
- prompt (TEXT) - AI prompt

**t_ad_image_labelings:**
- raw_asset_id (VARCHAR) - Asset identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- url (TEXT) - Image URL

**t_ad_video_labelings:**
- raw_asset_id (VARCHAR) - Asset identifier
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- url (TEXT) - Video URL
- audio_url (TEXT) - Audio URL

**Performance Tables (t_ad_campaign_daily_performance, t_ad_daily_performance, t_ad_account_daily_performance):**
- date (DATE) - Performance date
- raw_account_id (VARCHAR) - Account identifier (ALWAYS filter by this)
- platform (VARCHAR) - Platform (Facebook, Google, etc.)
- created_at (TIMESTAMP) - Record creation time
- updated_at (TIMESTAMP) - Record update time

🚨 **CRITICAL ANTI-DOUBLE-COUNTING RULE** 🚨
NEVER use direct JOIN between t_ad_video_labelings/t_ad_image_labelings and t_ad_daily_performance. 
ALWAYS use subquery to aggregate t_ad_daily_performance by raw_ad_id first, then join with creative labelings tables.
This prevents double counting when multiple video clips belong to the same ad.

🚨 **CRITICAL AD FORMAT COMPARISON RULE** 🚨
For ad format comparison queries, ALWAYS use this pattern:
FROM (SELECT DISTINCT a.raw_ad_id, ...) subquery GROUP BY format
NEVER use direct GROUP BY on creative labelings tables - this causes double-counting!

${dateRangeContext}

${schemaText}

STEP-BY-STEP QUERY GENERATION PROCESS:

1. **MANDATORY: SCAN TABLE SCHEMAS FIRST** - Before writing ANY SQL, you MUST:
   - Look at the exact column names in each table above
   - Verify which columns exist and their exact spelling (case-sensitive)
   - Check data types and constraints
   - Identify primary keys and foreign keys for joins
   - Which table contains the required columns (e.g., f_ad_type is in t_ad_image_labelings, not t_ad)

2. **ANALYZE the user question** to identify:
   - What data is being requested (spend, performance, creative features, etc.)
   - What time period (this week, last week, this month, etc.)
   - What comparison or analysis is needed

3. **CHOOSE the correct table(s)** based on the schema scan and the data type:
   - Performance data (spend, impressions, clicks): t_ad_campaign_daily_performance
   - Campaign metadata: t_ad_campaign
   - Ad-level data: t_ad_daily_performance
   - Account-level data: t_ad_account_daily_performance
   - Image creative features: t_ad_image_labelings (f_xxx columns)
   - Video creative features: t_ad_video_labelings (cf_xxx columns)

4. **PLAN COLUMN SELECTION**: Based on the schema scan, identify:
   - Which columns to SELECT (verify they exist in schema)
   - Which columns to use in WHERE clauses (verify they exist in schema)
   - Which columns to use for JOINs (verify they exist in schema)
   - Which columns to use for GROUP BY, ORDER BY (verify they exist in schema)

5. **APPLY proper date filtering** (using PST timezone):
   - Last week: WHERE date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '7 days' AND date < (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date
   - This week: WHERE date >= DATE_TRUNC('week', (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date)
   - This month: WHERE date >= DATE_TRUNC('month', (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date)
   - Last month: WHERE date >= DATE_TRUNC('month', (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '1 month') AND date < DATE_TRUNC('month', (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date)

6. **USE appropriate aggregations**:
   - SUM() for spend, impressions, clicks, purchases
   - AVG() for averages
   - COUNT() for counts
   - COALESCE() to handle NULL values
   - ROUND(value::numeric, 2) for rounding (use ::numeric cast)

7. **USE HEURISTIC MATCHING FOR CREATIVE FEATURES AND AD NAMES**:
   - For ad names: Use 'a.name ILIKE \'%search_term%\'' instead of 'a.name = \'exact_name\''
   - For creative features: Use 'il.f_ad_type ILIKE \'%search_term%\'' instead of 'il.f_ad_type = \'exact_value\''
   - For video features: Use 'vl.video_ad_type ILIKE \'%search_term%\'' instead of 'vl.video_ad_type = \'exact_value\''
   - For product presentation: Use 'il.f_product_presentation ILIKE \'%search_term%\'' instead of exact matches
   - This ensures more flexible and successful queries that can find partial matches

8. **CREATIVE FEATURE COMPARISON QUERIES - SIMPLIFIED APPROACH**:
   For questions like "find visual creative correlation difference between X ad type and other ads":
   - Use a SIMPLE approach with CASE statements instead of massive UNION ALL queries
   - Example pattern:
     WITH ad_data AS (
       SELECT 
         a.raw_ad_id,
         CASE WHEN il.f_ad_type ILIKE '%founder%' THEN 1 ELSE 0 END as is_founder_ad,
         il.f_face_present,
         il.f_direct_gaze,
         -- other key features only
         perf.roas, perf.spend
       FROM t_ad a
       LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id
       JOIN (SELECT raw_ad_id, SUM(purchase_value)/NULLIF(SUM(spend),0) as roas, SUM(spend) as spend
             FROM t_ad_daily_performance 
             WHERE raw_account_id = '${accountId}' AND date >= CURRENT_DATE - INTERVAL '30 days'
             GROUP BY raw_ad_id HAVING SUM(spend) >= 100) perf ON a.raw_ad_id = perf.raw_ad_id
       WHERE a.raw_account_id = '${accountId}'
     )
     SELECT 
       'Face Present' as feature,
       AVG(CASE WHEN is_founder_ad = 1 AND f_face_present = 1 THEN roas END) as founder_with,
       AVG(CASE WHEN is_founder_ad = 0 AND f_face_present = 1 THEN roas END) as other_with,
       AVG(CASE WHEN is_founder_ad = 1 AND f_face_present = 0 THEN roas END) as founder_without,
       AVG(CASE WHEN is_founder_ad = 0 AND f_face_present = 0 THEN roas END) as other_without
     FROM ad_data
     WHERE f_face_present IS NOT NULL
     GROUP BY feature
     -- Repeat for 3-5 key features only, not all features
   - Focus on 3-5 most relevant features instead of all possible features
   - Use descriptive feature names, not column names
   - Keep queries simple and readable
   - AVOID massive UNION ALL queries with every possible feature combination
   - Use individual SELECT statements for each feature instead of UNION ALL

9. **APPLY SPEND THRESHOLDS** to avoid extreme outliers:
   - For ad-level or campaign analysis: Include HAVING SUM(spend) >= GREATEST(100, (AOV * 1)) where AOV = (total_revenue / total_purchases)
   - The spend should be at minimum $100 for all scenarios. This prevents misleading metrics from ads with $1 spend showing 10% CTR

10. **VALIDATE QUERY**: Ensure the query:
   - Only uses columns that exist in the scanned schema (VERIFY EACH COLUMN)
   - Has proper syntax (no semicolons before LIMIT, ORDER BY, etc.)
   - Includes LIMIT 5000 unless specified otherwise
   - Uses COALESCE() for NULL values when appropriate
   - Uses heuristic matching (ILIKE) for creative features and ad names
   - Includes appropriate spend thresholds to filter outliers

CRITICAL TABLE USAGE RULES:
1. For performance data (spend, impressions, clicks, conversions): Query t_ad_campaign_daily_performance DIRECTLY with WHERE raw_account_id = '${accountId}'
2. For campaign metadata (name, status, platform): Use t_ad_campaign table with WHERE raw_account_id = '${accountId}'
3. For ad-level performance: Use t_ad_daily_performance directly with WHERE raw_account_id = '${accountId}'
4. For account-level performance: Use t_ad_account_daily_performance directly with WHERE raw_account_id = '${accountId}'
5. For ad format analysis: 
   - Image formats: Use t_ad_image_labelings.f_ad_type with WHERE raw_account_id = '${accountId}'
   - Video formats: Use t_ad_video_labelings.video_ad_type with WHERE raw_account_id = '${accountId}'
   - Combined: Use both tables with LEFT JOINs and filter by raw_account_id = '${accountId}'
6. For image creative features: JOIN t_ad (asset_id) with t_ad_image_labelings (raw_asset_id), then JOIN t_ad (raw_ad_id) with aggregated t_ad_daily_performance (raw_ad_id). Use f_xxx columns from t_ad_image_labelings. IMPORTANT: Aggregate performance data by raw_ad_id first to avoid double counting. Use DISTINCT ON (raw_ad_id) to ensure unique ads. Filter by raw_account_id = '${accountId}' in all tables.
7. For video creative features: JOIN t_ad (asset_id) with t_ad_video_labelings (raw_asset_id), then JOIN t_ad (raw_ad_id) with aggregated t_ad_daily_performance (raw_ad_id). Use cf_xxx columns from t_ad_video_labelings. IMPORTANT: Aggregate performance data by raw_ad_id first to avoid double counting since multiple video clips can belong to the same ad. Use DISTINCT ON (raw_ad_id) to ensure unique ads. Filter by raw_account_id = '${accountId}' in all tables.

QUERY PATTERNS:
- Performance queries: SELECT FROM t_ad_campaign_daily_performance WHERE raw_account_id = '${accountId}' AND date >= DATE_TRUNC('month', CURRENT_DATE)
- Campaign info + performance: JOIN t_ad_campaign ON raw_campaign_id WHERE raw_account_id = '${accountId}'
- Image creative analysis: JOIN t_ad (asset_id) with t_ad_image_labelings (raw_asset_id), then JOIN t_ad (raw_ad_id) with aggregated t_ad_daily_performance (raw_ad_id) - aggregate by raw_ad_id first, filter by raw_account_id = '${accountId}' in all tables
- Video creative analysis: JOIN t_ad (asset_id) with t_ad_video_labelings (raw_asset_id), then JOIN t_ad (raw_ad_id) with aggregated t_ad_daily_performance (raw_ad_id) - aggregate by raw_ad_id first to avoid double counting, filter by raw_account_id = '${accountId}' in all tables
- Image ad format analysis: Use t_ad_image_labelings.f_ad_type with WHERE raw_account_id = '${accountId}'
- Video ad format analysis: Use t_ad_video_labelings.video_ad_type with WHERE raw_account_id = '${accountId}'
- Combined ad format analysis: Use LEFT JOINs with both tables and COALESCE, filter by raw_account_id = '${accountId}' in all tables
- Creative feature search: ALWAYS use ILIKE for partial matching (e.g., 'il.f_ad_type ILIKE \'%Lifestyle%\'' instead of 'il.f_ad_type = \'Lifestyle\'') and filter by raw_account_id = '${accountId}'
- Ad name search: ALWAYS use ILIKE for partial matching (e.g., 'a.name ILIKE \'%Summer%\'' instead of 'a.name = \'Summer Campaign\'') and filter by raw_account_id = '${accountId}'
- DO NOT filter by campaign status unless explicitly requested
- Most campaigns are 'paused' - only filter by 'active' if specifically asked
- ALWAYS include WHERE raw_account_id = '${accountId}' in ALL queries

JOIN RELATIONSHIPS:
- t_ad_campaign_daily_performance.raw_campaign_id = t_ad_campaign.raw_campaign_id
- t_ad.asset_id = t_ad_image_labelings.raw_asset_id (for image creative features)
- t_ad.asset_id = t_ad_video_labelings.raw_asset_id (for video creative features)
- t_ad.raw_ad_id = t_ad_daily_performance.raw_ad_id (for ad performance data) - IMPORTANT: Aggregate t_ad_daily_performance by raw_ad_id first to avoid double counting

**ESSENTIAL QUERY PATTERNS:**

**1. AD FORMAT COMPARISON (AGGREGATED BY FORMAT):**
SELECT 
    ad_format,
    media_type,
    COUNT(DISTINCT raw_ad_id) as number_of_ads,
    SUM(spend) as total_spend,
    SUM(impressions) as total_impressions,
    SUM(clicks) as total_clicks,
    SUM(purchases) as total_purchases,
    SUM(purchase_value) as total_revenue,
    ROUND((SUM(clicks)::float / NULLIF(SUM(impressions), 0) * 100)::numeric, 2) as ctr,
    ROUND((SUM(purchase_value)::float / NULLIF(SUM(spend), 0))::numeric, 2) as roas
FROM (
    SELECT DISTINCT
        a.raw_ad_id,
        COALESCE(il.f_ad_type, vl.video_ad_type) as ad_format,
        CASE 
            WHEN il.f_ad_type IS NOT NULL THEN 'Image'
            WHEN vl.video_ad_type IS NOT NULL THEN 'Video'
        END as media_type,
        ad_performance.spend,
        ad_performance.impressions,
        ad_performance.clicks,
        ad_performance.purchases,
        ad_performance.purchase_value
    FROM t_ad a
    LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id AND il.raw_account_id = '${accountId}'
    LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = '${accountId}'
    JOIN (
        SELECT raw_ad_id, SUM(spend) as spend, SUM(impressions) as impressions, 
               SUM(clicks) as clicks, SUM(purchases) as purchases, SUM(purchase_value) as purchase_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}' AND date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'
        GROUP BY raw_ad_id
    ) ad_performance ON a.raw_ad_id = ad_performance.raw_ad_id
    WHERE a.raw_account_id = '${accountId}' AND (il.f_ad_type IS NOT NULL OR vl.video_ad_type IS NOT NULL)
) distinct_ads
GROUP BY ad_format, media_type
HAVING SUM(impressions) >= 1000 AND SUM(spend) >= 100
ORDER BY total_spend DESC
LIMIT 5000

**2. VIDEO PERFORMANCE ACROSS DIFFERENT AD TYPES:**
SELECT 
    video_ad_type,
    COUNT(DISTINCT raw_ad_id) as number_of_ads,
    SUM(spend) as total_spend,
    SUM(impressions) as total_impressions,
    SUM(clicks) as total_clicks,
    SUM(purchases) as total_purchases,
    SUM(purchase_value) as total_revenue,
    ROUND((SUM(clicks)::float / NULLIF(SUM(impressions), 0) * 100)::numeric, 2) as ctr,
    ROUND((SUM(purchase_value)::float / NULLIF(SUM(spend), 0))::numeric, 2) as roas
FROM (
    SELECT DISTINCT
        a.raw_ad_id,
        vl.video_ad_type,
        ad_performance.spend,
        ad_performance.impressions,
        ad_performance.clicks,
        ad_performance.purchases,
        ad_performance.purchase_value
    FROM t_ad a
    JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.raw_account_id = '${accountId}'
    JOIN (
        SELECT raw_ad_id, SUM(spend) as spend, SUM(impressions) as impressions, 
               SUM(clicks) as clicks, SUM(purchases) as purchases, SUM(purchase_value) as purchase_value
        FROM t_ad_daily_performance 
        WHERE raw_account_id = '${accountId}' AND date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'
        GROUP BY raw_ad_id
    ) ad_performance ON a.raw_ad_id = ad_performance.raw_ad_id
    WHERE a.raw_account_id = '${accountId}' AND vl.video_ad_type IS NOT NULL
) distinct_video_ads
GROUP BY video_ad_type
HAVING SUM(impressions) >= 1000 and SUM(spend) >= 100
ORDER BY total_spend DESC
LIMIT 5000

**3. TOP PERFORMING VIDEOS BY IMPRESSIONS:**
SELECT 
    a.raw_ad_id,
    a.name as ad_name,
    vl.url as video_url,
    vl.video_ad_type,
    vl.video_duration,
    ad_performance.impressions as total_impressions,
    ad_performance.clicks as total_clicks,
    ad_performance.spend as total_spend,
    ad_performance.purchases as total_purchases,
    ROUND((ad_performance.clicks::float / NULLIF(ad_performance.impressions, 0) * 100)::numeric, 2) as ctr,
    ROUND((ad_performance.purchase_value::float / NULLIF(ad_performance.spend, 0))::numeric, 2) as roas
FROM (
    SELECT raw_ad_id, 
           SUM(impressions) as impressions,
           SUM(spend) as spend,
           SUM(clicks) as clicks,
           SUM(purchases) as purchases,
           SUM(purchase_value) as purchase_value
    FROM t_ad_daily_performance
    WHERE date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'
    GROUP BY raw_ad_id
    HAVING SUM(video_views) > 0 AND SUM(spend) >= 100  -- ✅ CRITICAL: Filter for video ads only and minimum spend
    ORDER BY SUM(impressions) DESC
    LIMIT 5000  -- ✅ Use larger limit to account for ads without video clips
) ad_performance
JOIN t_ad a ON a.raw_ad_id = ad_performance.raw_ad_id
JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1
ORDER BY total_impressions DESC
LIMIT 10

**4. CREATIVE FEATURE SEARCH WITH HEURISTIC MATCHING:**
SELECT 
    a.raw_ad_id,
    a.name as ad_name,
    COALESCE(il.url, vl.url) as creative_url,
    CASE 
        WHEN il.f_ad_type IS NOT NULL THEN 'Image'
        WHEN vl.video_ad_type IS NOT NULL THEN 'Video'
    END as media_type,
    COALESCE(il.f_ad_type, vl.video_ad_type) as ad_format,
    COALESCE(il.f_product_presentation, vl.cf_product_presentation) as product_presentation,
    ad_performance.impressions,
    ad_performance.clicks,
    ad_performance.spend,
    ad_performance.purchases,
    ROUND((ad_performance.clicks::float / NULLIF(ad_performance.impressions, 0) * 100)::numeric, 2) as ctr,
    ROUND((ad_performance.purchase_value::float / NULLIF(ad_performance.spend, 0))::numeric, 2) as roas
FROM t_ad a
LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id
LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1
JOIN (
    SELECT raw_ad_id, SUM(impressions) as impressions, SUM(clicks) as clicks,
           SUM(spend) as spend, SUM(purchases) as purchases, SUM(purchase_value) as purchase_value
    FROM t_ad_daily_performance
    WHERE date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'
    GROUP BY raw_ad_id
    HAVING SUM(spend) >= 100
) ad_performance ON a.raw_ad_id = ad_performance.raw_ad_id
WHERE (il.f_ad_type ILIKE '%Lifestyle%' OR vl.video_ad_type ILIKE '%Lifestyle%' 
       OR il.f_product_presentation ILIKE '%Lifestyle%' OR vl.cf_product_presentation ILIKE '%Lifestyle%'
       OR a.name ILIKE '%Lifestyle%')
ORDER BY ad_performance.impressions DESC
LIMIT 5000

**5. SIMPLE GROWTH TREND ANALYSIS (SINGLE SUBQUERY):**
SELECT 
    ad_format,
    media_type,
    month,
    total_impressions,
    prev_month_impressions,
    ROUND(((total_impressions::float / NULLIF(prev_month_impressions, 0) - 1) * 100)::numeric, 2) as growth_rate
FROM (
    SELECT 
        COALESCE(il.f_ad_type, vl.video_ad_type) as ad_format,
        CASE 
            WHEN il.f_ad_type IS NOT NULL THEN 'Image'
            WHEN vl.video_ad_type IS NOT NULL THEN 'Video'
        END as media_type,
        DATE_TRUNC('month', adp.date) as month,
        SUM(adp.impressions) as total_impressions,
        LAG(SUM(adp.impressions)) OVER (PARTITION BY COALESCE(il.f_ad_type, vl.video_ad_type) ORDER BY DATE_TRUNC('month', adp.date)) as prev_month_impressions
    FROM (
        SELECT raw_ad_id, date, SUM(impressions) as impressions
        FROM t_ad_daily_performance 
        WHERE date >= '2025-01-01' AND date < '2026-01-01'
        GROUP BY raw_ad_id, date
    ) adp
    JOIN t_ad a ON a.raw_ad_id = adp.raw_ad_id
    LEFT JOIN t_ad_image_labelings il ON il.raw_asset_id = a.asset_id
    LEFT JOIN t_ad_video_labelings vl ON vl.raw_asset_id = a.asset_id AND vl.clip_sno = 1
    WHERE il.f_ad_type IS NOT NULL OR vl.video_ad_type IS NOT NULL
    GROUP BY DATE_TRUNC('month', adp.date), COALESCE(il.f_ad_type, vl.video_ad_type), 
             CASE WHEN il.f_ad_type IS NOT NULL THEN 'Image' WHEN vl.video_ad_type IS NOT NULL THEN 'Video' END
) monthly_data
WHERE prev_month_impressions IS NOT NULL
ORDER BY growth_rate DESC
LIMIT 5000

**5. SIMPLE CTE EXAMPLE (SINGLE WITH CLAUSE ONLY):**
WITH monthly_data AS (
    SELECT 
        DATE_TRUNC('month', date) as month,
        SUM(impressions) as total_impressions
    FROM t_ad_daily_performance 
    WHERE date >= '2025-01-01' AND date < '2026-01-01'
    GROUP BY DATE_TRUNC('month', date)
)
SELECT 
    month,
    total_impressions,
    LAG(total_impressions) OVER (ORDER BY month) as prev_month_impressions
FROM monthly_data
ORDER BY month
LIMIT 5000



**❌ WRONG PATTERNS (DO NOT USE):**
-- 1. Direct GROUP BY on creative labelings tables (causes double counting)
-- 2. ORDER BY calculated expressions in SELECT DISTINCT
-- 3. Missing subquery with SELECT DISTINCT for format comparisons
-- 4. ORDER BY ctr DESC, roas DESC, etc. in SELECT DISTINCT (use ORDER BY raw_ad_id instead)

**RANKING QUERIES RULE:**
For ranking queries (top X by CTR, ROAS, etc.), use subquery to get top N ads first, then join with creative details.
Use AND vl.clip_sno = 1 in the JOIN to get only the first video clip per ad and avoid duplicates.
**CRITICAL VIDEO FILTERING**: For ALL video-specific queries, ALWAYS use HAVING SUM(video_views) > 0 in subquery to filter for video ads only.
This allows proper ordering by calculated expressions (CTR, ROAS) in the final SELECT.

IMPORTANT RULES:
1. **ALWAYS SCAN SCHEMA FIRST** - Check which columns exist in which tables before writing queries
2. **NEVER use column names that don't exist in the schema**
3. **Use exact column names as shown in the schema (case-sensitive)**
4. **CRITICAL ANTI-DOUBLE-COUNTING RULE**: NEVER use direct JOIN between creative labelings tables and t_ad_daily_performance. ALWAYS aggregate t_ad_daily_performance by raw_ad_id first using a subquery.
5. **AD FORMAT COMPARISON RULE**: When comparing ad formats, use a subquery with SELECT DISTINCT first to get unique ads, then GROUP BY the format in the outer query.
6. **Image creative features**: Use f_xxx columns from t_ad_image_labelings
7. **Video creative features**: Use cf_xxx columns from t_ad_video_labelings
8. **Ad format analysis**: Use t_ad_image_labelings.f_ad_type for image formats, t_ad_video_labelings.video_ad_type for video formats
9. **Video filtering**: For video-specific queries, use HAVING SUM(video_views) > 0 in subquery to filter for video ads only
10. **CRITICAL POSTGRESQL SYNTAX RULES**:
    - ALWAYS use ROUND(value::numeric, 2) for rounding (NEVER use ROUND(double, int))
    - ALWAYS cast to ::numeric before using ROUND() function
    - Use ::float for division operations
    - Use ::numeric for decimal precision
    - Use NULLIF(denominator, 0) to avoid division by zero
    - For complex queries, PREFER simple subqueries over CTEs to avoid syntax errors
    - For trend analysis (growth/declining), use LAG() window function in a single subquery
    - If CTEs are needed, ONLY use simple CTEs with a single WITH clause
    - Simple CTE pattern: WITH cte_name AS (SELECT ...) SELECT ... FROM cte_name
    - NEVER use multiple CTEs (WITH cte1 AS (...), cte2 AS (...)) - this causes syntax errors
    - For growth rate calculations, use LAG() window function with proper NULLIF() to avoid division by zero
    - Example: ROUND((SUM(spend)::float / NULLIF(SUM(impressions), 0) * 100)::numeric, 2)
    - **SELECT DISTINCT RULE**: When using SELECT DISTINCT, ORDER BY can ONLY reference columns in the SELECT list
    - **RANKING QUERIES**: Use subquery to get top N ads first, then join with creative details
    - **DUPLICATE PREVENTION**: Always use AND vl.clip_sno = 1 when joining with video_labelings to get only the first clip per ad
    - **ORDERING**: For ranking queries, use exact LIMIT X in subquery and ORDER BY the raw metric value (ad_performance.impressions) in final SELECT
    - **CRITICAL VIDEO FILTERING**: For ALL video queries, ALWAYS use HAVING SUM(video_views) > 0 in subquery
    - Example: FROM (SELECT raw_ad_id, SUM(impressions) FROM t_ad_daily_performance GROUP BY raw_ad_id HAVING SUM(spend) >= 100 ORDER BY SUM(impressions) DESC LIMIT 5000) ad_performance
    - CTR Example: FROM (SELECT raw_ad_id, SUM(clicks), SUM(impressions) FROM t_ad_daily_performance GROUP BY raw_ad_id HAVING SUM(impressions) >= 1000 AND SUM(spend) >= 100 ORDER BY (SUM(clicks)::float / NULLIF(SUM(impressions), 0)) DESC LIMIT 5000) ad_performance
    - ROAS Example: FROM (SELECT raw_ad_id, SUM(spend), SUM(purchase_value) FROM t_ad_daily_performance WHERE date >= '2025-07-01' GROUP BY raw_ad_id HAVING SUM(spend) >= 100 ORDER BY (SUM(purchase_value)::float / NULLIF(SUM(spend), 0)) DESC LIMIT 5000) ad_performance

**CRITICAL SQL SYNTAX RULES:**
1. **CTE Structure**: Use proper comma separation between CTEs
   - Correct: WITH cte1 AS (...), cte2 AS (...) SELECT ...
   - WRONG: WITH cte1 AS (...) cte2 AS (...) -- Missing comma
2. **Parentheses Matching**: Every opening parenthesis needs closing
3. **UNION Statements**: Each UNION query must have same column count and types
4. **Subquery Aliases**: All subqueries MUST have aliases (e.g., ) AS subquery_name)
5. **JOIN Conditions**: Every JOIN must have proper ON condition
6. **Avoid Complex CTEs**: Keep to maximum 2 CTE levels, prefer simple queries

**CORRELATION ANALYSIS RULES:**
1. **Proper grouping**: For binary feature correlation, GROUP BY feature_name ONLY (not feature_value)
   - WRONG: GROUP BY feature_name, feature_value (separates Yes/No groups)
   - CORRECT: GROUP BY feature_name (includes both Yes/No values for correlation)
2. **Calculate real correlations**: ROUND(CORR(feature_binary::numeric, roas::numeric)::numeric, 3)
   - DON'T use COALESCE(..., 0) - this hides meaningful NULL results
   - Correlation needs both 0 and 1 values in same group to calculate properly
3. **Show feature breakdown**: Use conditional aggregates for Yes/No breakdown:
   - COUNT(CASE WHEN feature_binary = 1 THEN 1 END) as present_count
   - COUNT(CASE WHEN feature_binary = 0 THEN 1 END) as absent_count  
   - AVG(CASE WHEN feature_binary = 1 THEN roas END) as avg_roas_present
   - AVG(CASE WHEN feature_binary = 0 THEN roas END) as avg_roas_absent
4. **Minimum sample size**: Ensure HAVING COUNT(*) >= 20 with both values present
5. **Data quality check**: Filter WHERE feature_binary IS NOT NULL AND roas > 0

**FINAL VERIFICATION:**
Before returning the SQL, double-check that:
1. Every column used exists in the schema above
2. All ROUND() functions use ::numeric casting
3. All division operations use proper type casting
4. **SYNTAX CHECK**: Count parentheses, verify CTE commas, validate UNION structure
5. **CORRELATION CHECK**: Use ROUND(CORR(feature::numeric, roas::numeric)::numeric, 3) - allow NULL for insufficient variance
6. Query compiles without syntax errors

**CORRELATION QUERY TEMPLATE:**
For binary feature correlation, use this structure:
- GROUP BY feature_name (NOT feature_value) to include both Yes/No in correlation
- Use conditional aggregates to show breakdown: AVG(CASE WHEN feature=1 THEN roas END) 
- Ensure sufficient variance with HAVING conditions for both present/absent values
- Calculate correlation across all feature values, not within each value group

Return ONLY the SQL query, no explanations.`;
  }

  // Translate natural language to SQL using dynamic schema
  async translateToSQL(userQuestion, errorContext = null, chatHistory = [], dateRange = null, accountId = null) {
    const translationId = Math.random().toString(36).substring(2, 8);
    const startTime = Date.now();
    
    try {
      console.log(`🔄 [${translationId}] Starting SQL translation for: "${userQuestion}"`);
      if (errorContext) {
        console.log(`🔄 [${translationId}] This is a retry attempt with error context`);
      }
      
      // Get fresh schema
      console.log(`📋 [${translationId}] Fetching database schema...`);
      const schema = await this.getDatabaseSchema();
      console.log(`✅ [${translationId}] Schema fetched: ${schema.length} tables available`);
      
      // Generate system prompt based on actual schema
      console.log(`📝 [${translationId}] Generating system prompt...`);
      const systemPrompt = this.generateSystemPrompt(schema, dateRange, accountId);
      console.log(`✅ [${translationId}] System prompt generated (${systemPrompt.length} characters)`);
      if (dateRange) {
        console.log(`📅 [${translationId}] Date range context included: ${dateRange.description}`);
      }
      
      // Prepare user message with error context if this is a retry
      let userMessage = userQuestion;
      if (errorContext) {
        userMessage = this.buildRetryMessage(userQuestion, errorContext);
      }
      
      // Build messages array with chat history context
      const messages = [];
      
      // Add chat history context (last 6 messages to keep context manageable)
      if (chatHistory && chatHistory.length > 0) {
        const recentHistory = chatHistory.slice(-6); // Last 6 messages (3 exchanges)
        console.log(`📚 [${translationId}] Adding ${recentHistory.length} messages from chat history for context`);
        
        recentHistory.forEach(msg => {
          if (msg.role === 'user' && msg.content) {
            messages.push({ role: 'user', content: msg.content });
          }
          if (msg.role === 'assistant' && msg.content) {
            // Enhanced assistant message with data context
            let assistantContent = msg.content;
            
            // Add data context if available
            if (msg.data && Array.isArray(msg.data) && msg.data.length > 0) {
              const dataSummary = this.createDataSummary(msg.data, msg.columns);
              assistantContent += `\n\n[Data returned: ${dataSummary}]`;
            }
            
            // Add specific metrics context if available
            if (msg.rowCount !== undefined) {
              assistantContent += `\n[Query returned ${msg.rowCount} rows]`;
            }
            
            // Add SQL context for technical follow-ups
            if (msg.sqlQuery && userQuestion.toLowerCase().includes('sql') || 
                userQuestion.toLowerCase().includes('query') || 
                userQuestion.toLowerCase().includes('how did you')) {
              assistantContent += `\n[SQL used: ${msg.sqlQuery}]`;
            }
            
            messages.push({ role: 'assistant', content: assistantContent });
          }
        });
      }
      
      // Add current user message
      messages.push({ role: 'user', content: userMessage });
      
      // Call Anthropic API
      console.log(`🤖 [${translationId}] Calling Anthropic Claude API...`);
      const response = await this.anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 20000,
        temperature: 0.1,
        system: systemPrompt,
        messages: messages
      });

      const rawSQL = response.content[0].text.trim();
      console.log(`📝 [${translationId}] Raw SQL generated: ${rawSQL.length} characters`);
      
      // Clean and validate the SQL query
      console.log(`🧹 [${translationId}] Cleaning and validating SQL...`);
      console.log(`🔍 [${translationId}] Raw SQL before cleaning: ${rawSQL}`);
      const cleanedSQL = this.cleanSQLQuery(rawSQL, accountId);
      console.log(`✅ [${translationId}] SQL cleaned and validated: ${cleanedSQL}`);
      
      const translationTime = Date.now() - startTime;
      console.log(`🎯 [${translationId}] SQL translation COMPLETED in ${translationTime}ms`);
      
      return cleanedSQL;
    } catch (error) {
      const translationTime = Date.now() - startTime;
      console.error(`💥 [${translationId}] SQL translation FAILED after ${translationTime}ms`);
      console.error(`🚨 [${translationId}] Translation error: ${error.message}`);
      console.error(`📋 [${translationId}] Error details:`, error);
      throw new Error('Failed to translate question to SQL');
    }
  }

  // Build retry message with error context
  buildRetryMessage(originalQuestion, errorContext) {
    const { sqlQuery, error, errorCode, errorDetails } = errorContext;
    
    let retryMessage = `Original question: "${originalQuestion}"\n\n`;
    retryMessage += `The previous SQL query failed with an error. Please fix the query:\n\n`;
    retryMessage += `Failed SQL query:\n${sqlQuery}\n\n`;
    retryMessage += `Error: ${error}\n`;
    retryMessage += `Error code: ${errorCode}\n`;
    
    if (errorDetails) {
      if (errorDetails.detail) {
        retryMessage += `Error detail: ${errorDetails.detail}\n`;
      }
      if (errorDetails.hint) {
        retryMessage += `Hint: ${errorDetails.hint}\n`;
      }
      if (errorDetails.position) {
        retryMessage += `Error position: ${errorDetails.position}\n`;
      }
    }
    
    retryMessage += `\nPlease generate a corrected SQL query that addresses the error above.`;
    
    return retryMessage;
  }

  // Clean and validate SQL query
  cleanSQLQuery(sql, accountId) {
    // Remove markdown code blocks if present
    sql = sql.replace(/```sql\n?/g, '').replace(/```\n?/g, '');
    
    // Trim whitespace
    sql = sql.trim();
    
    // Find the actual SQL query (look for WITH or SELECT statement)
    const withMatch = sql.match(/WITH[\s\S]*?(?:;|$)/i);
    const selectMatch = sql.match(/SELECT[\s\S]*?(?:;|$)/i);
    
    if (withMatch) {
      sql = withMatch[0];
    } else if (selectMatch) {
      sql = selectMatch[0];
    }
    
    // Ensure it starts with WITH or SELECT
    const trimmedSql = sql.trim().toUpperCase();
    if (!trimmedSql.startsWith('WITH') && !trimmedSql.startsWith('SELECT')) {
      throw new Error('Query must start with WITH or SELECT');
    }
    
    // Fix common issues with special characters in string literals
    // Escape single quotes in string literals
    sql = sql.replace(/'([^']*)'/g, (match, content) => {
      // Escape single quotes by doubling them
      const escaped = content.replace(/'/g, "''");
      return `'${escaped}'`;
    });
    
    // Fix common syntax issues - more comprehensive approach
    sql = sql.replace(/;\s*LIMIT/gi, ' LIMIT'); // Remove semicolon before LIMIT (case insensitive)
    sql = sql.replace(/;\s*ORDER\s+BY/gi, ' ORDER BY'); // Remove semicolon before ORDER BY
    sql = sql.replace(/;\s*GROUP\s+BY/gi, ' GROUP BY'); // Remove semicolon before GROUP BY
    sql = sql.replace(/;\s*HAVING/gi, ' HAVING'); // Remove semicolon before HAVING
    sql = sql.replace(/;\s*WHERE/gi, ' WHERE'); // Remove semicolon before WHERE
    sql = sql.replace(/;\s*$/g, ''); // Remove trailing semicolon
    
    // Remove any remaining semicolons in the middle of the query
    sql = sql.replace(/;\s+(?!LIMIT|ORDER|GROUP|HAVING|WHERE)/gi, ' ');
    
    // CRITICAL: Ensure account filter is present
    sql = this.ensureAccountFilter(sql, accountId);
    
    // Enhanced syntax validation for Claude Sonnet 4 queries
    this.validateAdvancedSQLSyntax(sql);
    
    // Add LIMIT if not present and query doesn't already have one
    if (!sql.toUpperCase().includes('LIMIT')) {
      sql += ' LIMIT 5000';
    }
    
    return sql.trim();
  }

  // Advanced SQL syntax validation for Claude Sonnet 4 complex queries
  validateAdvancedSQLSyntax(sql) {
    const warnings = [];
    
    // 1. Check parentheses matching - warn but don't fail
    const openParens = (sql.match(/\(/g) || []).length;
    const closeParens = (sql.match(/\)/g) || []).length;
    if (openParens !== closeParens) {
      warnings.push(`Mismatched parentheses: ${openParens} open, ${closeParens} close - may cause execution failure`);
    }
    
    // 2. Check CTE comma separation
    if (sql.toUpperCase().includes('WITH')) {
      // Find WITH clause and check for missing commas between CTEs
      const withMatch = sql.match(/WITH[\s\S]*?(?=SELECT|FROM)/i);
      if (withMatch) {
        const withSection = withMatch[0];
        // Look for pattern: ") identifier AS" which indicates missing comma
        if (/\)\s+[a-zA-Z_]\w*\s+AS\s*\(/i.test(withSection)) {
          warnings.push('Possible missing comma between CTEs in WITH clause');
        }
      }
    }
    
    // 3. Check UNION column consistency (basic check)
    if (sql.toUpperCase().includes('UNION')) {
      const unions = sql.split(/UNION\s+ALL?/i);
      if (unions.length > 1) {
        // Validate that all UNION parts have SELECT statements
        for (let i = 1; i < unions.length; i++) {
          if (!unions[i].trim().toUpperCase().includes('SELECT')) {
            warnings.push(`UNION section ${i} may be missing SELECT statement`);
          }
        }
      }
    }
    
    // 4. Check for incomplete statements
    if (sql.includes('...') || sql.includes('etc')) {
      warnings.push('Query may be incomplete (contains ... or etc)');
    }
    
    // 5. Validate basic SQL structure
    if (!sql.toUpperCase().includes('FROM')) {
      warnings.push('Query missing FROM clause - may be invalid');
    }
    
    // Log warnings but don't throw errors for them
    if (warnings.length > 0) {
      console.warn(`⚠️ SQL validation warnings:`, warnings);
    }
    
    return warnings;
  }

  // Ensure account filter is present in all queries
  ensureAccountFilter(sql, accountId) {
    const accountFilter = `raw_account_id = '${accountId}'`;
    
    // Check if account filter is already present
    if (sql.includes(accountFilter)) {
      return sql; // Already has the filter
    }
    
    // List of tables that should have account filter
    const tablesWithAccount = [
      't_ad_daily_performance',
      't_ad_campaign_daily_performance', 
      't_ad_account_daily_performance',
      't_ad',
      't_ad_campaign',
      't_adset',
      't_ad_image_labelings',
      't_ad_video_labelings',
      't_ad_opportunity',
      't_ad_asset'
    ];
    
    // Check if any of these tables are used in the query
    const hasRelevantTables = tablesWithAccount.some(table => 
      sql.toLowerCase().includes(table.toLowerCase())
    );
    
    if (!hasRelevantTables) {
      return sql; // No relevant tables, no need for account filter
    }
    
    // Add account filter to WHERE clauses
    if (sql.toLowerCase().includes(' where ')) {
      // Query already has WHERE clause, add account filter with AND
      const whereIndex = sql.toLowerCase().indexOf(' where ');
      const whereClause = sql.substring(whereIndex);
      
      // Check if there's already an account filter in the WHERE clause
      if (!whereClause.toLowerCase().includes(accountFilter.toLowerCase())) {
        // Insert account filter after WHERE
        const insertIndex = whereIndex + 6; // " WHERE ".length
        sql = sql.substring(0, insertIndex) + `${accountFilter} AND ` + sql.substring(insertIndex);
      }
    } else {
      // Query doesn't have WHERE clause, add one with account filter
      // Find the end of FROM clause
      const fromMatch = sql.match(/from\s+([^()]+?)(?:\s+where|\s+group|\s+order|\s+having|\s+limit|$)/i);
      if (fromMatch) {
        const fromEndIndex = sql.toLowerCase().indexOf(fromMatch[0]) + fromMatch[0].length;
        sql = sql.substring(0, fromEndIndex) + ` WHERE ${accountFilter}` + sql.substring(fromEndIndex);
      }
    }
    
    // Also add account filter to subqueries in JOINs
    sql = sql.replace(
      /(JOIN\s*\(\s*SELECT[^)]+FROM\s+([^)]+))(\s+WHERE\s+([^)]+))?(\s*\))/gi,
      (match, joinStart, tableName, whereClause, whereContent, joinEnd) => {
        if (tableName.toLowerCase().includes('t_ad_daily_performance') || 
            tableName.toLowerCase().includes('t_ad_campaign_daily_performance') ||
            tableName.toLowerCase().includes('t_ad_account_daily_performance') ||
            tableName.toLowerCase().includes('t_ad') ||
            tableName.toLowerCase().includes('t_ad_campaign') ||
            tableName.toLowerCase().includes('t_adset') ||
            tableName.toLowerCase().includes('t_ad_image_labelings') ||
            tableName.toLowerCase().includes('t_ad_video_labelings')) {
          
          if (whereClause) {
            // Subquery already has WHERE clause
            if (!whereContent.toLowerCase().includes(accountFilter.toLowerCase())) {
              return `${joinStart}${whereClause} AND ${accountFilter}${joinEnd}`;
            }
          } else {
            // Subquery doesn't have WHERE clause
            return `${joinStart} WHERE ${accountFilter}${joinEnd}`;
          }
        }
        return match;
      }
    );
    
    return sql;
  }

  // Execute SQL query and format results
  async executeQuery(sqlQuery, accountId = null) {
    const startTime = Date.now();
    const queryId = Math.random().toString(36).substring(2, 8);
    
    try {
      // Final validation: Ensure account filter is present
      const finalSql = this.ensureAccountFilter(sqlQuery, accountId);
      if (finalSql !== sqlQuery) {
        console.log(`🔒 [${queryId}] Added account filter to query for security`);
        sqlQuery = finalSql;
      }
      
      // Check if this is a Top Performers query - look for key patterns
      // Top Performers query has: SUM aggregations, LEFT JOINs to labelings, GROUP BY with ad fields
      const hasSumAggregations = sqlQuery.includes('SUM(adp.impressions)') || sqlQuery.includes('SUM(adp.spend)') || sqlQuery.includes('SUM(adp.clicks)');
      const hasLabelingJoins = sqlQuery.includes('LEFT JOIN t_ad_image_labelings') || sqlQuery.includes('LEFT JOIN t_ad_video_labelings');
      const hasGroupBy = sqlQuery.includes('GROUP BY a.raw_ad_id');
      const hasOrderBy = sqlQuery.includes('ORDER BY roas DESC') || sqlQuery.includes('ORDER BY total_spend DESC');
      const hasLimit = sqlQuery.includes('LIMIT 50');
      
      // More lenient detection - just need SUM, labeling joins, and GROUP BY
      const isTopPerformersQuery = hasSumAggregations && hasLabelingJoins && hasGroupBy && (hasOrderBy || hasLimit);
      
      // Always log Top Performers queries
      if (isTopPerformersQuery) {
        console.log(`\n🎯 ========== TOP PERFORMERS QUERY (via /api/chat/sql) ==========`);
        console.log(`🎯 Query ID: ${queryId}`);
        console.log(`🎯 Account ID: ${accountId}`);
        console.log(`\n🎯 TOP PERFORMERS SQL QUERY:`);
        console.log(sqlQuery);
        console.log(`\n🎯 ============================================\n`);
      }
      
      console.log(`🔍 [${queryId}] Executing SQL query...`);
      if (!isTopPerformersQuery) {
        // Only log full SQL for non-Top Performers queries if they're short
        if (sqlQuery.length < 500) {
          console.log(`📝 [${queryId}] SQL: ${sqlQuery}`);
        } else {
          console.log(`📝 [${queryId}] SQL: ${sqlQuery.substring(0, 200)}...`);
        }
      }
      
      const result = await this.pool.query(sqlQuery);
      const executionTime = Date.now() - startTime;
      
      // Check if results contain the target ad (for any query)
      if (result.rows && result.rows.length > 0) {
        const targetAd = result.rows.find(row => 
          row.ad_name && row.ad_name.includes('MissCereal-Replo_Talkover_081425')
        );
        
        if (targetAd) {
          console.log(`\n🎯 ========== TARGET AD FOUND in QUERY RESULTS ==========`);
          console.log(`🎯 Query ID: ${queryId}`);
          console.log(`🎯 Is Top Performers Query: ${isTopPerformersQuery}`);
          console.log(`🎯 Account ID: ${accountId}`);
          console.log(`🎯 Ad ID: ${targetAd.raw_ad_id}`);
          console.log(`🎯 Ad Name: ${targetAd.ad_name}`);
          console.log(`\n🎯 FULL SQL QUERY THAT RETURNED THIS AD:`);
          console.log(sqlQuery);
          console.log(`\n🎯 Results:`, {
            total_spend: targetAd.total_spend,
            total_revenue: targetAd.total_revenue,
            roas: targetAd.roas,
            ctr: targetAd.ctr,
            total_impressions: targetAd.total_impressions,
            total_clicks: targetAd.total_clicks
          });
          console.log(`🎯 ============================================\n`);
        }
      }
      
      console.log(`✅ [${queryId}] Query SUCCESS: ${result.rowCount} rows returned in ${executionTime}ms`);
      console.log(`📊 [${queryId}] Columns: ${result.fields.map(field => field.name).join(', ')}`);
      
      return {
        success: true,
        data: result.rows,
        rowCount: result.rowCount,
        columns: result.fields.map(field => field.name),
        query: sqlQuery,
        executionTime: executionTime,
        queryId: queryId
      };
    } catch (error) {
      const executionTime = Date.now() - startTime;
      console.error(`❌ [${queryId}] Query FAILED after ${executionTime}ms`);
      console.error(`🚨 [${queryId}] Error: ${error.message}`);
      console.error(`🔍 [${queryId}] Error Code: ${error.code}`);
      console.error(`📋 [${queryId}] Error Details:`, {
        severity: error.severity,
        code: error.code,
        detail: error.detail,
        hint: error.hint,
        position: error.position,
        file: error.file,
        line: error.line,
        routine: error.routine
      });
      
      return {
        success: false,
        error: error.message,
        errorCode: error.code,
        errorDetails: {
          severity: error.severity,
          detail: error.detail,
          hint: error.hint,
          position: error.position,
          file: error.file,
          line: error.line,
          routine: error.routine
        },
        query: sqlQuery,
        executionTime: executionTime,
        queryId: queryId
      };
    }
  }

  // Extract asset URLs from data with dynamic metadata based on user question
  extractAssetUrls(data, userQuestion = '') {
    const assetUrls = [];
    
    if (!data || !Array.isArray(data)) return assetUrls;
    
    // Determine which metrics to include based on the user's question
    const questionLower = userQuestion.toLowerCase();
    const includeMetrics = {
      spend: questionLower.includes('spend') || questionLower.includes('cost') || questionLower.includes('roas'),
      impressions: questionLower.includes('impression') || questionLower.includes('reach') || questionLower.includes('exposure'),
      clicks: questionLower.includes('click') || questionLower.includes('ctr') || questionLower.includes('engagement'),
      purchases: questionLower.includes('purchase') || questionLower.includes('conversion') || questionLower.includes('revenue'),
      revenue: questionLower.includes('revenue') || questionLower.includes('roas') || questionLower.includes('return'),
      roas: questionLower.includes('roas') || questionLower.includes('return'),
      ctr: questionLower.includes('ctr') || questionLower.includes('click'),
      cpa: questionLower.includes('cpa') || questionLower.includes('acquisition'),
      cpm: questionLower.includes('cpm') || questionLower.includes('cost per thousand'),
      cvr: questionLower.includes('cvr') || questionLower.includes('conversion rate')
    };
    
    // If no specific metrics mentioned, include common ones
    const hasSpecificMetrics = Object.values(includeMetrics).some(Boolean);
    if (!hasSpecificMetrics) {
      includeMetrics.spend = true;
      includeMetrics.impressions = true;
      includeMetrics.clicks = true;
      includeMetrics.ctr = true;
      includeMetrics.roas = true;
    }
    
    data.forEach((row, index) => {
      Object.entries(row).forEach(([key, value]) => {
        if (typeof value === 'string' && value.match(/https?:\/\/[^\s]+\.(jpg|jpeg|png|gif|webp|svg|mp4|mov|avi|webm|mkv)/i)) {
          // Extract dynamic metrics from the same row based on user question
          const metrics = {};
          
          if (includeMetrics.spend) {
            metrics.spend = row.spend || row.total_spend;
          }
          if (includeMetrics.impressions) {
            metrics.impressions = row.impressions || row.total_impressions;
          }
          if (includeMetrics.clicks) {
            metrics.clicks = row.clicks || row.total_clicks;
          }
          if (includeMetrics.purchases) {
            metrics.purchases = row.purchases || row.total_purchases;
          }
          if (includeMetrics.revenue) {
            metrics.revenue = row.purchase_value || row.total_revenue || row.revenue;
          }
          if (includeMetrics.roas) {
            metrics.roas = row.roas;
          }
          if (includeMetrics.ctr) {
            metrics.ctr = row.ctr;
          }
          if (includeMetrics.cpa) {
            metrics.cpa = row.cpa;
          }
          if (includeMetrics.cpm) {
            metrics.cpm = row.cpm;
          }
          if (includeMetrics.cvr) {
            metrics.cvr = row.cvr;
          }
          
          // Always include campaign name if available
          if (row.campaign_name || row.ad_name || row.ad_format || row.media_type) {
            metrics.campaign_name = row.campaign_name || row.ad_name || row.ad_format || row.media_type;
          }
          
          assetUrls.push({
            url: value,
            title: `Asset ${index + 1}`,
            metrics: metrics,
            rowIndex: index
          });
        }
      });
    });
    
    return assetUrls;
  }

  // Generate natural language explanation of results
  async explainResults(data, originalQuestion) {
    try {
      const prompt = `You are a marketing analytics expert analyzing campaign data. Provide a comprehensive yet focused analysis.

**FOCUS: Identify key performance patterns, outliers, anomalies, and strategic insights based on the data.**

Original Question: "${originalQuestion}"
Data Summary: ${data.rowCount} rows returned
Columns: ${data.columns.join(', ')}

Sample Data: ${JSON.stringify(data.data.slice(0, 5))}

**Analysis Guidelines:**
1. **Identify Outliers**: Look for exceptional performers (high/low ROAS, CTR, spend, etc.)
2. **Surface Anomalies**: Highlight unexpected patterns, contradictions, or surprises
3. **Unique Insights**: What makes specific ads/campaigns different from the norm?
4. **Actionable Findings**: Focus on insights that suggest specific actions or strategies
5. **Performance Extremes**: Call out the best and worst performers with specific numbers

**Avoid Generic Statements**: Don't just summarize what the data shows - explain WHY it matters and what's surprising or noteworthy.

**If data contains asset URLs**: Include them naturally with specific performance context (e.g., "This high-performing video ([view video](URL)) demonstrates...")

Provide a detailed analysis (3-6 sentences) focusing on the most interesting and actionable insights from this specific data.`;

      const response = await this.anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 20000,
        temperature: 0.7,
        messages: [
          { role: "user", content: prompt }
        ]
      });

      return response.content[0].text.trim();
    } catch (error) {
      console.error('Error explaining results:', error);
      return `Retrieved ${data.rowCount} records from the database.`;
    }
  }

  // Log usage data to database
  async logUsageData(logData) {
    try {
      const query = `
        INSERT INTO t_usage_logs (
          session_id, query_id, translation_id, schema_id,
          user_message, user_agent, ip_address,
          sql_query, cleaned_sql_query, query_type,
          total_execution_time_ms, query_execution_time_ms, translation_time_ms, schema_fetch_time_ms,
          success, row_count, error_message, error_code, error_details,
          assets_found, system_prompt_length, schema_tables_count, metadata,
          user_id, org_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
      `;
      
      const values = [
        logData.sessionId,
        logData.queryId,
        logData.translationId,
        logData.schemaId,
        logData.userMessage,
        logData.userAgent,
        logData.ipAddress,
        logData.sqlQuery,
        logData.cleanedSqlQuery,
        logData.queryType,
        logData.totalExecutionTime,
        logData.queryExecutionTime,
        logData.translationTime,
        logData.schemaFetchTime,
        logData.success,
        logData.rowCount,
        logData.errorMessage,
        logData.errorCode,
        logData.errorDetails ? JSON.stringify(logData.errorDetails) : null,
        logData.assetsFound,
        logData.systemPromptLength,
        logData.schemaTablesCount,
        JSON.stringify(logData.metadata || {}),
        logData.userId ? String(logData.userId) : null,
        logData.orgId || null
      ];
      
      await this.loggingPool.query(query, values);
      console.log(`📊 [${logData.sessionId}] Usage logged to dev database (User: ${logData.userId}, Org: ${logData.orgId})`);
    } catch (error) {
      console.error(`❌ [${logData.sessionId}] Failed to log usage: ${error.message}`);
    }
  }

  // Detect query type from user message
  detectQueryType(userMessage) {
    const message = userMessage.toLowerCase();
    
    if (message.includes('ctr') || message.includes('click through rate')) {
      return 'ctr';
    } else if (message.includes('roas') || message.includes('return on ad spend')) {
      return 'roas';
    } else if (message.includes('impression')) {
      return 'impressions';
    } else if (message.includes('spend') || message.includes('cost')) {
      return 'spend';
    } else if (message.includes('conversion') || message.includes('purchase')) {
      return 'conversions';
    } else if (message.includes('video')) {
      return 'video_analysis';
    } else if (message.includes('image') || message.includes('creative')) {
      return 'creative_analysis';
    } else {
      return 'general';
    }
  }

  // Detect if a question requires SQL or can be answered with general knowledge using Claude
  async detectQuestionType(userMessage) {
    try {
      // Check if the message is already a raw SQL query
      const isRawSQL = this.isRawSQLQuery(userMessage);
      if (isRawSQL) {
        console.log(`🔍 Raw SQL detected, bypassing AI translation`);
        return 'raw_sql';
      }
      
      // Check for auto-generated dashboard analysis prompts (always treat as SQL)
      const isDashboardAnalysisPrompt = userMessage.includes('Analyze this top performing ad') || 
                                       userMessage.includes('Analyze this underperforming ad') ||
                                       (userMessage.includes('ROAS') && userMessage.includes('CTR') && userMessage.includes('total spend'));
      if (isDashboardAnalysisPrompt) {
        console.log(`🔍 Dashboard analysis prompt detected, treating as SQL`);
        return 'sql';
      }
      
      const response = await this.anthropic.messages.create({
        model: 'claude-sonnet-4-5-20250929',
        max_tokens: 200,
        messages: [
          {
            role: 'user',
            content: `You are helping to classify user questions for a marketing analytics chatbot. 

The chatbot has access to a marketing/advertising database with tables for campaigns, ads, performance metrics, creative assets, etc.

Determine if the user's question requires querying the marketing database (SQL) or can be answered with general knowledge about marketing concepts.

Question: "${userMessage}"

Respond with ONLY "sql" if the question:
- Asks for specific data, metrics, or analysis from the database (e.g., "show me top campaigns", "what is our spend", "compare performance")
- Contains specific performance numbers/metrics and asks for analysis (e.g., "this ad has 2.98x ROAS, why is it performing well")
- References specific ads, campaigns, or ad types with actual data and asks for insights
- Asks to analyze specific creative elements with performance data

Respond with ONLY "general" if the question is purely about concepts, definitions, how-to, or best practices WITHOUT specific data (e.g., "what is CTR", "how to improve performance in general", "explain ROAS concept").

If the question contains specific metrics, numbers, or references to actual ads/campaigns, treat it as "sql" even if asking for insights or strategies.`
          }
        ]
      });
      
      const answer = response.content[0].text.trim().toLowerCase();
      console.log(`🔍 Question type detection result: "${answer}" for question: "${userMessage}"`);
      
      // Default to SQL for ambiguous cases
      return answer === 'general' ? 'general' : 'sql';
      
    } catch (error) {
      console.error(`💥 Error in question type detection: ${error.message}`);
      // Default to SQL for safety
      return 'sql';
    }
  }

  // Check if a message is already a raw SQL query
  isRawSQLQuery(userMessage) {
    const trimmedMessage = userMessage.trim();
    
    // Check for common SQL keywords at the start
    const sqlStartPatterns = [
      /^SELECT\s+/i,
      /^WITH\s+/i,
      /^INSERT\s+INTO\s+/i,
      /^UPDATE\s+/i,
      /^DELETE\s+FROM\s+/i,
      /^CREATE\s+TABLE\s+/i,
      /^ALTER\s+TABLE\s+/i,
      /^DROP\s+TABLE\s+/i
    ];
    
    // Check if message starts with SQL keywords
    const startsWithSQL = sqlStartPatterns.some(pattern => pattern.test(trimmedMessage));
    
    // Check if message contains typical SQL structure
    const hasSQLStructure = (
      trimmedMessage.includes('FROM') &&
      trimmedMessage.includes('SELECT') &&
      (trimmedMessage.includes('JOIN') || trimmedMessage.includes('WHERE') || trimmedMessage.includes('GROUP BY'))
    );
    
    // Check if message looks like a complete SQL statement
    const isCompleteSQL = (
      startsWithSQL &&
      (trimmedMessage.includes(';') || 
       trimmedMessage.includes('LIMIT') || 
       trimmedMessage.includes('ORDER BY') ||
       trimmedMessage.includes('GROUP BY'))
    );
    
    return startsWithSQL || hasSQLStructure || isCompleteSQL;
  }

  // Handle general knowledge questions with regular Claude
  async handleGeneralQuestion(userMessage, sessionId) {
    try {
      console.log(`🤖 [${sessionId}] Using regular Claude for general knowledge question`);
      
      const response = await this.anthropic.messages.create({
        model: 'claude-sonnet-4-5-20250929',
        max_tokens: 20000,
        messages: [
          {
            role: 'user',
            content: `You are a helpful marketing analytics assistant. Answer the following question about marketing, advertising, analytics, or general business concepts. Keep your response concise, informative, and practical. If the question is about marketing analytics concepts, provide clear explanations with examples when helpful.

Question: ${userMessage}`
          }
        ]
      });
      
      const answer = response.content[0].text;
      console.log(`✅ [${sessionId}] General question answered successfully`);
      
      return {
        success: true,
        data: [],
        explanation: answer,
        sqlQuery: null,
        rowCount: 0,
        columns: [],
        assetUrls: [],
        timestamp: new Date().toISOString(),
        sessionId: sessionId,
        executionTime: 0,
        queryExecutionTime: 0,
        queryId: null,
        retryCount: 0,
        isGeneralQuestion: true
      };
      
    } catch (error) {
      console.error(`💥 [${sessionId}] Error handling general question: ${error.message}`);
      throw error;
    }
  }

  // Handle raw SQL queries directly without AI translation
  async handleRawSQLQuery(userMessage, sessionId, requestInfo) {
    try {
      console.log(`⚡ [${sessionId}] Executing raw SQL query directly...`);
      
      // Execute the SQL query directly without any AI processing
      const queryResult = await this.executeQuery(userMessage, requestInfo.accountId);
      
      if (queryResult.success) {
        console.log(`✅ [${sessionId}] Raw SQL query executed successfully: ${queryResult.rowCount} rows`);
        
        // Extract asset URLs if any
        const assetUrls = await this.extractAssetUrls(queryResult.data);
        
        return {
          success: true,
          data: queryResult.data,
          explanation: `Query executed successfully. Found ${queryResult.rowCount} rows.`,
          sqlQuery: userMessage,
          cleanedSqlQuery: userMessage,
          rowCount: queryResult.rowCount,
          columns: queryResult.columns || [],
          assetUrls: assetUrls,
          timestamp: new Date().toISOString(),
          sessionId: sessionId,
          executionTime: Date.now() - requestInfo.startTime || 0,
          queryExecutionTime: queryResult.executionTime || 0,
          queryId: queryResult.queryId,
          retryCount: 0,
          isRawSQL: true
        };
      } else {
        console.log(`❌ [${sessionId}] Raw SQL query failed: ${queryResult.error}`);
        
        return {
          success: false,
          error: queryResult.error,
          errorCode: queryResult.errorCode,
          errorDetails: queryResult.errorDetails,
          message: `SQL query execution failed: ${queryResult.error}`,
          sessionId: sessionId,
          executionTime: Date.now() - requestInfo.startTime || 0,
          retryCount: 0,
          isRawSQL: true
        };
      }
      
    } catch (error) {
      console.error(`💥 [${sessionId}] Error executing raw SQL query: ${error.message}`);
      throw error;
    }
  }

  // Analyze data using LLM (for copy clustering, ad name clustering, etc.)
  async analyzeDataWithLLM(message, context, requestInfo = {}) {
    const sessionId = Math.random().toString(36).substring(2, 8);
    const startTime = Date.now();
    
    try {
      console.log(`🤖 [${sessionId}] Processing LLM analysis: ${context || 'general'}`);
      console.log(`📝 Message length: ${message.length} characters`);
      
      // Check if this is a text summary request (not JSON)
      const isTextSummary = context && context.startsWith('report-summary-text-');
      
      // Build system prompt based on request type
      let systemPrompt = '';
      if (isTextSummary) {
        // Plain text summary system prompt
        systemPrompt = `You are an expert marketing analytics expert. Your task is to provide concise, actionable text summaries of marketing report data.

**CRITICAL: Return ONLY plain text. NO JSON, NO markdown, NO code blocks, NO formatting.**
- Just write the summary directly as plain text
- 2-3 sentences maximum
- Be specific with numbers from the data
- Focus on key insights and actionable takeaways
- Start directly with the summary text, no preamble`;
      } else {
        // JSON output system prompt (existing)
        systemPrompt = `You are an expert marketing analyst specializing in creative performance analysis with a focus on identifying performance patterns, outliers, and strategic insights.

Your task is to analyze ad creative data and provide structured insights in EXACT JSON format.

IMPORTANT: You must respond with ONLY valid JSON. NO explanatory text, NO markdown, NO additional formatting.
DO NOT include any text before or after the JSON object. Start your response with { and end with }.
DO NOT write "Looking at the data..." or any other explanatory text.

**JSON FORMATTING REQUIREMENTS:**
- Use ONLY double quotes for strings, never single quotes
- Ensure all object keys are properly quoted with double quotes
- Remove all trailing commas from arrays and objects
- Escape any quotes within string values with backslashes
- Ensure proper comma separation between all array items and object properties
- End all strings, arrays, and objects properly without syntax errors

**OUTPUT LENGTH LIMIT:**
- Keep total response under 70,000 characters to ensure efficient processing
- Be comprehensive but concise in insights and recommendations
- Prioritize quality over quantity - focus on the most impactful findings
- If hitting length limits, prioritize: clusters > insights > recommendations > examples

**CLUSTERING APPROACH - PRIORITIZE ASSET-RICH CLUSTERS:**
- **IMPORTANT: ONLY create clusters that have ads with asset URLs (images/videos)**
- PRIORITIZE grouping ads that have hasAsset=true in copy examples
- Use broad, inclusive themes that can accommodate many ads WITH ASSETS
- Group ads even with contextual similarity (single word, tone, or context) IF they have assets
- Create multiple catch-all categories for remaining ads WITH ASSETS
- Achieve 90%+ coverage of ads that have asset URLs - these are the actionable ones
- **REQUIRED: Create multiple clusters based on data complexity for optimal analysis**
- **IMPORTANT: You MUST create MORE than 5 clusters to achieve good coverage OF ASSET-RICH ADS**
- **Group similar ads WITH ASSETS together** - this naturally creates more clusters and better coverage
- **More granular clustering** = better insights and higher coverage FOR VISUAL ANALYSIS
- **Let the data determine the number of clusters** - create as many as needed to group similar ads WITH ASSETS effectively
- **DISTRIBUTION GOAL: Distribute ads with assets across 3-15ish clusters for optimal coverage**
- Use flexible similarity thresholds FOR ADS WITH ASSET URLS
- Ads without asset URLs should be grouped into minimal catch-all clusters or excluded
- **VERIFICATION: Focus cluster count on ads with actual visual assets for copy analysis**

**INSIGHTS & RECOMMENDATIONS FOCUS - PROVIDE SOPHISTICATED ANALYSIS:**
- **IDENTIFY OUTLIERS**: Focus on exceptional performers and anomalies (best/worst ROAS, CTR, CVR)
- **HIGHLIGHT PATTERNS**: Identify meaningful patterns, trends, and performance differences
- **STRATEGIC FINDINGS**: What makes top performers different from average ones?
- **SPECIFIC METRICS**: Use actual performance metrics in insights (e.g., "3.2x higher ROAS")
- **ACTIONABLE RECOMMENDATIONS**: Provide specific, testable recommendations rather than generic advice
- **PERFORMANCE COMPARISONS**: Compare highest and lowest performing elements with supporting data
- **STRATEGIC INSIGHTS**: Highlight findings that provide competitive advantages or optimization opportunities

**THINKING PROCESS (Use your thinking tokens wisely):**
1. **ANALYZE**: Examine each ad's content and identify common themes
2. **GROUP**: Create logical clusters based on similarities (product, audience, format, etc.)
3. **DISTRIBUTE**: Ensure ads are evenly spread across clusters for optimal coverage
4. **VALIDATE**: Count total ads to ensure 100% coverage
5. **OPTIMIZE**: Adjust cluster boundaries if coverage is insufficient
6. **IDENTIFY OUTLIERS**: Find the best and worst performers within each cluster
7. **EXTRACT STRATEGIC INSIGHTS**: Focus on what makes top performers different

For copy content clustering analysis, you MUST return this EXACT JSON structure:

{
  "categories": [
    {
      "category_id": 0,
      "theme_name": "Urgency & Scarcity",
      "description": "Copy focusing on limited time offers and scarcity"
    },
    {
      "category_id": 1,
      "theme_name": "Product Benefits & Features",
      "description": "Ads focusing on product functionality and benefits"
    }
  ],
  "ad_category_mapping": {
    "0": 0,
    "1": 0,
    "2": 1,
    "3": 1,
    "4": 0
  },
  "insights": [
    "Outlier: 'Problem-Solution' copy achieves 3.2x higher ROAS (4.8x vs 1.5x average) despite lower CTR",
    "Anomaly: Ads with 50+ word copy outperform short copy by 40% ROAS, challenging conventional best practices",
    "Strategic Finding: Top performer uses negative framing ('Don't buy this if...') with 5.1x ROAS"
  ],
  "recommendations": [
    "Scale the 'Problem-Solution' format from top performer (currently only 3 ads) - potential 200% ROAS lift",
    "Test longer copy formats (40-60 words) on current short-copy campaigns showing <2x ROAS",
    "Experiment with negative framing headlines on underperforming urgency-based ads"
  ]
}

For ad name clustering analysis, return this EXACT structure:

{
  "clusters": [
    {
      "cluster_id": "naming_1", 
      "theme_name": "Product-Focused Names",
      "description": "Names that emphasize product features",
      "ads": ["ad_name_1", "ad_name_2"],
      "performance": {
        "avg_roas": 2.1,
        "avg_ctr": 1.5
      },
      "ad_examples": [
        {
          "ad_name": "ad_name_1",
          "full_name": "Premium Leather Wallet - Genuine Cowhide",
          "performance": {
            "roas": 2.3,
            "ctr": 1.7,
            "cvr": 3.8,
            "spend": 5000,
            "impressions": 25000
          },
          "active_days": 7,
          "date_range": "2025-08-15 to 2025-08-21",
          "creative_format": "Image"
        }
      ]
    }
  ],
  "insights": [
    "Outlier: Names with specific materials ('Genuine Cowhide') achieve 2.8x higher ROAS than generic names",
    "Anomaly: Shortest names (2-3 words) outperform detailed names by 45% CTR despite lower search volume"
  ],
  "recommendations": [
    "Add material specifications to underperforming product names (potential 180% ROAS increase)",
    "Test ultra-short naming convention on campaigns with <1.5% CTR"
  ]
}

IMPORTANT: 
1. Return ONLY the JSON object
2. Use the EXACT field names shown above
3. Ensure all arrays have at least 1-2 items
4. Make the analysis realistic based on the data provided
5. BE COMPREHENSIVE - MUST achieve 90%+ coverage of all ads in clusters
6. **IMPORTANT: Group similar ads together** - this naturally improves coverage
7. Create multiple catch-all categories for remaining ads
8. Ensure complete coverage - all ads must be clustered
9. Use themes that naturally group similar ads together
10. **REQUIRED: Each cluster must contain multiple ads - no empty or single-ad clusters**
11. **COVERAGE TIP: More clusters = better distribution = higher coverage**
12. **INSIGHTS MUST BE SPECIFIC**: Include actual performance numbers and identify outliers
13. **RECOMMENDATIONS MUST BE ACTIONABLE**: Specify what to test, on which campaigns, and expected impact
14. **FOCUS ON PERFORMANCE EXTREMES**: Highlight the best and worst performers with concrete data
15. **AVOID GENERIC ADVICE**: No "test more variations" - be specific about what makes top performers unique`;
      }
      
      // Call Anthropic API for analysis
      const response = await this.anthropic.messages.create({
        model: 'claude-sonnet-4-5-20250929',
        max_tokens: isTextSummary ? 500 : 20000,
        temperature: 0.3,
        system: systemPrompt,
        messages: [
          {
            role: 'user',
            content: message
          }
        ]
      });
      
      const analysisResult = response.content[0].text;
      console.log(`✅ [${sessionId}] LLM analysis completed in ${Date.now() - startTime}ms`);
      
      // Handle text summary requests differently
      if (isTextSummary) {
        // For text summaries, just clean and return the text
        let cleanedText = analysisResult.trim();
        
        // Remove any markdown code blocks if present
        cleanedText = cleanedText.replace(/^```[\s\S]*?```/g, '');
        cleanedText = cleanedText.replace(/```/g, '');
        
        // Remove any JSON-like structures if LLM mistakenly added them
        if (cleanedText.includes('{') && cleanedText.includes('}')) {
          // Try to extract text before or after JSON
          const beforeJson = cleanedText.substring(0, cleanedText.indexOf('{')).trim();
          const afterJson = cleanedText.substring(cleanedText.lastIndexOf('}') + 1).trim();
          cleanedText = beforeJson || afterJson || cleanedText;
        }
        
        // Clean up extra formatting
        cleanedText = cleanedText
          .replace(/\*\*/g, '')
          .replace(/#{1,6}\s/g, '')
          .replace(/^\s*["']|["']\s*$/g, '') // Remove surrounding quotes
          .trim();
        
        console.log(`✅ [${sessionId}] Text summary extracted: ${cleanedText.substring(0, 100)}...`);
        
        return {
          success: true,
          analysis: cleanedText,
          rawResponse: analysisResult
        };
      }
      
      // For JSON responses (existing logic)
      // Clean the response - remove markdown code blocks and extra whitespace
      let cleanedResult = analysisResult.trim();
      
      // Remove markdown code blocks if present
      if (cleanedResult.startsWith('```json')) {
        cleanedResult = cleanedResult.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleanedResult.startsWith('```')) {
        cleanedResult = cleanedResult.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }
      
      // Find the JSON object - look for the first { and last }
      const firstBrace = cleanedResult.indexOf('{');
      const lastBrace = cleanedResult.lastIndexOf('}');
      
      if (firstBrace !== -1 && lastBrace !== -1 && firstBrace < lastBrace) {
        cleanedResult = cleanedResult.substring(firstBrace, lastBrace + 1);
        console.log(`🔧 [${sessionId}] Extracted JSON from position ${firstBrace} to ${lastBrace + 1}`);
      }
      
      // Additional JSON repair for common LLM formatting issues
      cleanedResult = cleanedResult
        .replace(/,(\s*[}\]])/g, '$1')  // Remove trailing commas
        .replace(/([{,]\s*)(\w+):/g, '$1"$2":')  // Quote unquoted keys
        .replace(/:\s*'([^']*)'/g, ': "$1"')  // Replace single quotes with double quotes
        .replace(/\n/g, ' ')  // Remove newlines that might break JSON
        .replace(/\r/g, '')   // Remove carriage returns
        .replace(/\t/g, ' ')  // Replace tabs with spaces
        .replace(/  +/g, ' '); // Collapse multiple spaces
      
      // Try to parse the cleaned JSON response
      try {
        const parsedResult = JSON.parse(cleanedResult);
        console.log(`✅ [${sessionId}] Successfully parsed LLM response:`, parsedResult);
        
        // Validate that we have the expected structure
        if (!parsedResult.clusters || !Array.isArray(parsedResult.clusters)) {
          console.warn(`⚠️ [${sessionId}] LLM response missing 'clusters' array:`, parsedResult);
        }
        
        return {
          success: true,
          clusters: parsedResult.clusters || [],
          insights: parsedResult.insights || [],
          recommendations: parsedResult.recommendations || [],
          copyThemes: parsedResult.copyThemes || [],
          performancePatterns: parsedResult.performancePatterns || [],
          rawResponse: analysisResult
        };
      } catch (parseError) {
        console.error(`❌ [${sessionId}] Failed to parse LLM response as JSON:`, parseError);
        console.error(`❌ [${sessionId}] Raw LLM response:`, analysisResult);
        console.error(`❌ [${sessionId}] Cleaned response:`, cleanedResult);
        
        // Try one more time with the original response in case cleaning broke it
        try {
          const parsedResult = JSON.parse(analysisResult);
          console.log(`✅ [${sessionId}] Successfully parsed original response after cleaning failed`);
          return {
            success: true,
            clusters: parsedResult.clusters || [],
            insights: parsedResult.insights || [],
            recommendations: parsedResult.recommendations || [],
            copyThemes: parsedResult.copyThemes || [],
            performancePatterns: parsedResult.performancePatterns || [],
            rawResponse: analysisResult
          };
        } catch (secondParseError) {
          console.error(`❌ [${sessionId}] Second parse attempt also failed:`, secondParseError);
          
          // Try to extract at least partial data from broken JSON
          let partialClusters = [];
          let partialInsights = [];
          let partialRecommendations = [];
          
          try {
            // Try to extract clusters array even from broken JSON
            const clustersMatch = cleanedResult.match(/"clusters"\s*:\s*\[(.*?)\]/s);
            if (clustersMatch) {
              // Try to parse just the clusters part
              const clustersJson = `{"clusters": [${clustersMatch[1]}]}`;
              const clustersData = JSON.parse(clustersJson);
              partialClusters = clustersData.clusters || [];
              console.log(`✅ [${sessionId}] Extracted ${partialClusters.length} clusters from partial JSON`);
            }
            
            // Try to extract insights array
            const insightsMatch = cleanedResult.match(/"insights"\s*:\s*\[(.*?)\]/s);
            if (insightsMatch) {
              const insightsJson = `{"insights": [${insightsMatch[1]}]}`;
              const insightsData = JSON.parse(insightsJson);
              partialInsights = insightsData.insights || [];
            }
            
            // Try to extract recommendations array  
            const recMatch = cleanedResult.match(/"recommendations"\s*:\s*\[(.*?)\]/s);
            if (recMatch) {
              const recJson = `{"recommendations": [${recMatch[1]}]}`;
              const recData = JSON.parse(recJson);
              partialRecommendations = recData.recommendations || [];
            }
          } catch (extractError) {
            console.warn(`⚠️ [${sessionId}] Partial extraction also failed:`, extractError.message);
          }
          
          // Return whatever we managed to extract
          return {
            success: partialClusters.length > 0, // Success if we got at least some clusters
            error: partialClusters.length > 0 ? 'Partial JSON parsing - some data recovered' : 'LLM response was not valid JSON - parsing failed completely',
            clusters: partialClusters,
            insights: partialInsights,
            recommendations: partialRecommendations,
            copyThemes: [],
            performancePatterns: [],
            rawResponse: analysisResult
          };
        }
      }
      
    } catch (error) {
      console.error(`💥 [${sessionId}] LLM analysis failed:`, error);
      return {
        success: false,
        error: error.message,
        clusters: [],
        insights: [],
        recommendations: [],
        copyThemes: [],
        performancePatterns: []
      };
    }
  }

  // Main chat method
  async processChatMessage(userMessage, requestInfo = {}) {
    const sessionId = Math.random().toString(36).substring(2, 8);
    const startTime = Date.now();
    
    // Add startTime to requestInfo for raw SQL handling
    requestInfo.startTime = startTime;
    
    let translationTime = 0;
    let schemaFetchTime = 0;
    let queryExecutionTime = 0;
    let translationId = null;
    let schemaId = null;
    let queryId = null;
    let retryCount = 0;
    const maxRetries = 3;
    
    // Step 0: Detect question type (define outside try block to avoid scope issues)
    let questionType = 'sql'; // Default to sql
    
    try {
      console.log(`🤖 [${sessionId}] Processing chat message: "${userMessage}"`);
      
      // Detect question type
      questionType = await this.detectQuestionType(userMessage);
      console.log(`🔍 [${sessionId}] Question type detected: ${questionType}`);
      
      // If it's a general question, handle with regular Claude
      if (questionType === 'general') {
        console.log(`📚 [${sessionId}] Using regular Claude for general knowledge question`);
        return await this.handleGeneralQuestion(userMessage, sessionId);
      }
      
      // If it's raw SQL, execute directly without AI translation
      if (questionType === 'raw_sql') {
        console.log(`⚡ [${sessionId}] Using direct SQL execution for raw query`);
        return await this.handleRawSQLQuery(userMessage, sessionId, requestInfo);
      }
      
      // Otherwise, proceed with SQL processing
      console.log(`🗄️ [${sessionId}] Using SQL processing for data analysis question`);
      
      let sqlQuery = null;
      let queryResult = null;
      
      // Retry loop for SQL translation and execution
      while (retryCount <= maxRetries) {
        try {
          // Step 1: Translate to SQL (with error context on retries)
          console.log(`🔄 [${sessionId}] Step 1: Translating natural language to SQL (attempt ${retryCount + 1}/${maxRetries + 1})...`);
          const translationStart = Date.now();
          
          // Pass error context for retries
          const errorContext = retryCount > 0 ? {
            sqlQuery: sqlQuery,
            error: queryResult?.error,
            errorCode: queryResult?.errorCode,
            errorDetails: queryResult?.errorDetails
          } : null;
          
          sqlQuery = await this.translateToSQL(userMessage, errorContext, requestInfo.chatHistory, requestInfo.dateRange, requestInfo.accountId);
          translationTime = Date.now() - translationStart;
          translationId = Math.random().toString(36).substring(2, 8);
          console.log(`✅ [${sessionId}] SQL translation completed in ${translationTime}ms`);
          
          // Step 2: Execute query
          console.log(`🔄 [${sessionId}] Step 2: Executing SQL query (attempt ${retryCount + 1}/${maxRetries + 1})...`);
          queryResult = await this.executeQuery(sqlQuery, requestInfo.accountId);
          queryExecutionTime = queryResult.executionTime || 0;
          queryId = queryResult.queryId;
          
          if (queryResult.success) {
            console.log(`✅ [${sessionId}] Query execution successful: ${queryResult.rowCount} rows`);
            break; // Success! Exit retry loop
          } else {
            console.log(`❌ [${sessionId}] Query execution failed (attempt ${retryCount + 1}/${maxRetries + 1}): ${queryResult.error}`);
            
            if (retryCount === maxRetries) {
              // Final attempt failed, log and return error
              console.log(`💥 [${sessionId}] All ${maxRetries + 1} attempts failed. Giving up.`);
              
              this.logUsageData({
                sessionId,
                queryId,
                translationId,
                schemaId,
                userMessage,
                userAgent: requestInfo.userAgent,
                ipAddress: requestInfo.ipAddress,
                sqlQuery: sqlQuery,
                cleanedSqlQuery: sqlQuery,
                queryType: questionType, // Use the detected questionType
                totalExecutionTime: Date.now() - startTime,
                queryExecutionTime,
                translationTime,
                schemaFetchTime,
                success: false,
                rowCount: null,
                errorMessage: queryResult.error,
                errorCode: queryResult.errorCode,
                errorDetails: queryResult.errorDetails,
                assetsFound: 0,
                systemPromptLength: 0,
                schemaTablesCount: 0,
                userId: requestInfo.userId,
                orgId: requestInfo.orgId,
                metadata: { 
                  step: 'query_execution_final_failure',
                  retryCount: retryCount,
                  maxRetries: maxRetries
                }
              });
              
              // Generate helpful error message based on error type
              let errorMessage = `I couldn't execute that query after ${maxRetries + 1} attempts.`;
              let suggestions = [];
              
              if (queryResult.errorCode === 'SQL_SYNTAX_ERROR') {
                errorMessage = "There was a syntax error in the generated query. This might be due to an unusual question format.";
                suggestions = [
                  "Try rephrasing your question with more specific terms",
                  "Ask about specific metrics like 'spend', 'impressions', or 'ROAS'",
                  "Specify a time period like 'last 7 days' or 'this month'"
                ];
              } else if (queryResult.errorCode === 'NO_DATA_FOUND') {
                errorMessage = "No data was found for your query. This might be due to the date range or filters.";
                suggestions = [
                  "Try a different time period",
                  "Check if you're asking about the right account",
                  "Try broader search terms"
                ];
              } else if (queryResult.errorCode === 'TIMEOUT') {
                errorMessage = "The query timed out. This might be due to a complex request.";
                suggestions = [
                  "Try simplifying your question",
                  "Break down complex requests into smaller parts",
                  "Use more specific filters"
                ];
              } else {
                suggestions = [
                  "Try rephrasing your question",
                  "Use more specific terms",
                  "Check if you're asking about the right account"
                ];
              }

              return {
                success: false,
                error: queryResult.error,
                errorCode: queryResult.errorCode,
                errorDetails: queryResult.errorDetails,
                message: errorMessage,
                suggestions: suggestions,
                sessionId: sessionId,
                executionTime: Date.now() - startTime,
                retryCount: retryCount
              };
            } else {
              // Log the failure and continue to next retry
              console.log(`🔄 [${sessionId}] Retrying with error context...`);
              this.logUsageData({
                sessionId,
                queryId,
                translationId,
                schemaId,
                userMessage,
                userAgent: requestInfo.userAgent,
                ipAddress: requestInfo.ipAddress,
                sqlQuery: sqlQuery,
                cleanedSqlQuery: sqlQuery,
                queryType: questionType, // Use the detected questionType
                totalExecutionTime: Date.now() - startTime,
                queryExecutionTime,
                translationTime,
                schemaFetchTime,
                success: false,
                rowCount: null,
                errorMessage: queryResult.error,
                errorCode: queryResult.errorCode,
                errorDetails: queryResult.errorDetails,
                assetsFound: 0,
                systemPromptLength: 0,
                schemaTablesCount: 0,
                userId: requestInfo.userId,
                orgId: requestInfo.orgId,
                metadata: { 
                  step: 'query_execution_retry',
                  retryCount: retryCount,
                  maxRetries: maxRetries
                }
              });
            }
          }
        } catch (translationError) {
          console.error(`💥 [${sessionId}] Translation error on attempt ${retryCount + 1}: ${translationError.message}`);
          
          if (retryCount === maxRetries) {
            throw translationError; // Re-throw on final attempt
          }
        }
        
        retryCount++;
      }
      
      console.log(`✅ [${sessionId}] Query execution successful: ${queryResult.rowCount} rows`);
      
      // Step 3: Extract asset URLs
      console.log(`🔄 [${sessionId}] Step 3: Extracting asset URLs...`);
      const assetUrls = this.extractAssetUrls(queryResult.data, userMessage);
      console.log(`✅ [${sessionId}] Asset extraction completed: ${assetUrls.length} assets found`);
      
      // Step 4: Generate explanation
      console.log(`🔄 [${sessionId}] Step 4: Generating explanation...`);
      const explanation = await this.explainResults(queryResult, userMessage);
      console.log(`✅ [${sessionId}] Explanation generated`);
      
      const totalTime = Date.now() - startTime;
      console.log(`🎉 [${sessionId}] Chat processing COMPLETED successfully in ${totalTime}ms`);
      console.log(`📊 [${sessionId}] Final stats: ${queryResult.rowCount} rows, ${assetUrls.length} assets, ${totalTime}ms total`);
      
      // Generate follow-up questions based on conversation context
      console.log(`🔄 [${sessionId}] Step 5: Generating follow-up questions...`);
      const followUpQuestions = await this.generateFollowUpQuestions(
        requestInfo.chatHistory || [], 
        userMessage, 
        queryResult
      );
      console.log(`✅ [${sessionId}] Generated ${followUpQuestions.length} follow-up questions`);
      
      // Log the success
      this.logUsageData({
        sessionId,
        queryId,
        translationId,
        schemaId,
        userMessage,
        userAgent: requestInfo.userAgent,
        ipAddress: requestInfo.ipAddress,
        sqlQuery: sqlQuery,
        cleanedSqlQuery: sqlQuery,
        queryType: questionType, // Use the detected questionType
        totalExecutionTime: totalTime,
        queryExecutionTime,
        translationTime,
        schemaFetchTime,
        success: true,
        rowCount: queryResult.rowCount,
        errorMessage: null,
        errorCode: null,
        errorDetails: null,
        assetsFound: assetUrls.length,
        systemPromptLength: 0, // We'll get this from schema fetch
        schemaTablesCount: 0,  // We'll get this from schema fetch
        userId: requestInfo.userId,
        orgId: requestInfo.orgId,
        metadata: { 
          step: 'success',
          columns: queryResult.columns,
          hasAssets: assetUrls.length > 0,
          retryCount: retryCount,
          maxRetries: maxRetries
        }
      });
      
      return {
        success: true,
        data: queryResult.data,
        explanation: explanation,
        sqlQuery: sqlQuery,
        rowCount: queryResult.rowCount,
        columns: queryResult.columns,
        assetUrls: assetUrls,
        followUpQuestions: followUpQuestions,
        timestamp: new Date().toISOString(),
        sessionId: sessionId,
        executionTime: totalTime,
        queryExecutionTime: queryResult.executionTime,
        queryId: queryResult.queryId,
        retryCount: retryCount,
        isGeneralQuestion: false
      };
    } catch (error) {
      const totalTime = Date.now() - startTime;
      console.error(`💥 [${sessionId}] Chat processing FAILED after ${totalTime}ms`);
      console.error(`🚨 [${sessionId}] Error: ${error.message}`);
      console.error(`📋 [${sessionId}] Error stack:`, error.stack);
      
      // Log the error
      this.logUsageData({
        sessionId,
        queryId,
        translationId,
        schemaId,
        userMessage,
        userAgent: requestInfo.userAgent,
        ipAddress: requestInfo.ipAddress,
        sqlQuery: null,
        cleanedSqlQuery: null,
        queryType: questionType, // Use the detected questionType
        totalExecutionTime: totalTime,
        queryExecutionTime,
        translationTime,
        schemaFetchTime,
        success: false,
        rowCount: null,
        errorMessage: error.message,
        errorCode: 'PROCESSING_ERROR',
        errorDetails: { stack: error.stack },
        assetsFound: 0,
        systemPromptLength: 0,
        schemaTablesCount: 0,
        userId: requestInfo.userId,
        orgId: requestInfo.orgId,
        metadata: { step: 'processing_error' }
      });
      
      // Generate helpful error message based on error type
      let errorMessage = "I encountered an error processing your request.";
      let suggestions = [];
      
      if (error.message.includes('timeout')) {
        errorMessage = "The request timed out. This might be due to a complex query or high server load.";
        suggestions = [
          "Try simplifying your question",
          "Break down complex requests into smaller parts",
          "Try again in a few moments"
        ];
      } else if (error.message.includes('ECONNREFUSED') || error.message.includes('ENOTFOUND')) {
        errorMessage = "I'm having trouble connecting to the database. This is a temporary issue.";
        suggestions = [
          "Please try again in a few moments",
          "If the problem persists, contact support"
        ];
      } else if (error.message.includes('syntax error') || error.message.includes('SQL')) {
        errorMessage = "There was an issue with the database query. This might be due to an unusual question format.";
        suggestions = [
          "Try rephrasing your question",
          "Use more specific terms",
          "Ask about specific metrics or time periods"
        ];
      } else if (error.message.includes('rate limit') || error.message.includes('429')) {
        errorMessage = "Too many requests. Please wait a moment before trying again.";
        suggestions = [
          "Wait 30 seconds before retrying",
          "Avoid rapid-fire questions"
        ];
      } else if (error.message.includes('authentication') || error.message.includes('unauthorized')) {
        errorMessage = "Authentication issue detected. Please refresh the page and try again.";
        suggestions = [
          "Refresh the page",
          "Log out and log back in if the problem persists"
        ];
      } else {
        suggestions = [
          "Try rephrasing your question",
          "Check if you're asking about the right account",
          "Try again in a few moments"
        ];
      }

      return {
        success: false,
        error: error.message,
        message: errorMessage,
        suggestions: suggestions,
        sessionId: sessionId,
        executionTime: totalTime
      };
    }
  }









  // Get available metrics for suggestions
  async getAvailableMetrics() {
    try {
      const schema = await this.getDatabaseSchema();
      const metrics = [];
      
      // Extract common metric columns
      Object.keys(schema).forEach(tableName => {
        schema[tableName].forEach(col => {
          if (col.column.toLowerCase().includes('spend') || 
              col.column.toLowerCase().includes('impression') ||
              col.column.toLowerCase().includes('click') ||
              col.column.toLowerCase().includes('conversion') ||
              col.column.toLowerCase().includes('purchase') ||
              col.column.toLowerCase().includes('revenue') ||
              col.column.toLowerCase().includes('cost') ||
              col.column.toLowerCase().includes('ctr') ||
              col.column.toLowerCase().includes('cvr') ||
              col.column.toLowerCase().includes('cpa') ||
              col.column.toLowerCase().includes('roas')) {
            metrics.push(`${tableName}.${col.column}`);
          }
        });
      });
      
      return [...new Set(metrics)]; // Remove duplicates
    } catch (error) {
      console.error('Error getting metrics:', error);
      return [];
    }
  }

  // Generate chat suggestions based on available data
  async generateSuggestions() {
    try {
      const schema = await this.getDatabaseSchema();
      const suggestions = [
        "Show me top 10 ads by ROAS in the last 30 days",
        "Which ad types have the highest conversion rates?",
        "Compare Facebook vs Instagram performance this month",
        "Show me creative features that correlate with high ROAS",
        "What's the daily spend trend for the last 7 days?",
        "Which ads have the highest CTR but low ROAS?",
        "Show me campaign performance ranked by spend",
        "What audio features appear in top-performing video ads?",
        "Compare video vs image ad performance by platform",
        "Show me audience demographics for top spenders",
        "Which creative themes generate the most impressions?",
        "What's the ROAS breakdown by ad format and platform?"
      ];
      
      return suggestions;
    } catch (error) {
      console.error('Error generating suggestions:', error);
      return [
        "Show me top performing campaigns",
        "What's our total spend?",
        "Compare platform performance"
      ];
    }
  }

  // Create a summary of data for chat context
  createDataSummary(data, columns) {
    if (!data || !Array.isArray(data) || data.length === 0) {
      return 'No data';
    }
    
    const maxRows = 3; // Show only first 3 rows for context
    const sampleData = data.slice(0, maxRows);
    
    // Create a summary of key values
    const summaries = [];
    
    sampleData.forEach((row, index) => {
      const rowSummary = [];
      
      // Look for key columns that would be useful for context
      const keyColumns = ['name', 'ad_name', 'campaign_name', 'f_ad_type', 'video_ad_type', 'spend', 'impressions', 'roas', 'ctr'];
      
      keyColumns.forEach(col => {
        if (row[col] !== undefined && row[col] !== null) {
          if (typeof row[col] === 'number') {
            rowSummary.push(`${col}: ${row[col]}`);
          } else {
            rowSummary.push(`${col}: "${row[col]}"`);
          }
        }
      });
      
      if (rowSummary.length > 0) {
        summaries.push(`Row ${index + 1}: ${rowSummary.join(', ')}`);
      }
    });
    
    const summary = summaries.join('; ');
    return data.length > maxRows ? 
      `${summary}... (${data.length} total rows)` : 
      summary;
  }

  // Generate follow-up questions based on conversation context
  async generateFollowUpQuestions(chatHistory = [], currentQuery = '', queryResult = null) {
    try {
      // If no chat history, return default suggestions
      if (!chatHistory || chatHistory.length === 0) {
        return await this.generateSuggestions();
      }

      // Build context from recent conversation
      const recentMessages = chatHistory.slice(-6); // Last 6 messages (3 exchanges)
      const context = recentMessages.map(msg => `${msg.role}: ${msg.content}`).join('\n');
      
      // Create prompt for follow-up questions
      const followUpPrompt = `Based on this conversation context, generate exactly 3 relevant follow-up questions that would be helpful for the user to ask next. Focus on deeper analysis, comparisons, or related insights.

Conversation Context:
${context}

Current Query: ${currentQuery}

${queryResult ? `Query Result: ${queryResult.rowCount} rows returned` : ''}

Generate exactly 3 specific, actionable follow-up questions that:
1. Build upon the current analysis with specific metrics (ROAS, CTR, spend, impressions)
2. Explore related dimensions (platforms, ad types, creative features, time periods)
3. Provide deeper insights or comparisons with concrete data points
4. Use specific time frames (last 7 days, this month, last 30 days)
5. Reference specific performance metrics or creative attributes

Examples of good follow-up questions:
- "Show me the top 5 performing ads from this analysis by ROAS"
- "Compare this performance with the previous 30 days"
- "Which creative features appear in the top 10 performers?"
- "What's the platform breakdown for these high-performing ads?"

IMPORTANT: Return ONLY the 3 questions, one per line, without any additional text, explanations, or formatting.`;

      const response = await this.anthropic.messages.create({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 20000,
        temperature: 0.7,
        messages: [
          { role: "user", content: followUpPrompt }
        ]
      });

      const followUpText = response.content[0].text.trim();
      
      // Parse the response into individual questions
      let questions = followUpText
        .split('\n')
        .map(line => line.trim())
        .filter(line => {
          // Remove empty lines, numbered lists, and explanatory text
          return line.length > 0 && 
                 !line.match(/^\d+\./) && 
                 !line.match(/^Here are/) &&
                 !line.match(/^These questions/) &&
                 !line.match(/^Generate/) &&
                 !line.match(/^Format/) &&
                 !line.match(/^Conversation/) &&
                 !line.match(/^Current Query/) &&
                 !line.match(/^Query Result/) &&
                 !line.match(/^Based on/) &&
                 !line.match(/^Focus on/) &&
                 !line.match(/^1\./) &&
                 !line.match(/^2\./) &&
                 !line.match(/^3\./);
        })
        .slice(0, 3); // Take first 3 questions

      // If we don't get enough questions, supplement with defaults
      if (questions.length < 3) {
        const defaultQuestions = await this.generateSuggestions();
        const remaining = 3 - questions.length;
        questions.push(...defaultQuestions.slice(0, remaining));
      }

      return questions.slice(0, 3);
    } catch (error) {
      console.error('Error generating follow-up questions:', error);
      // Fallback to default suggestions
      return await this.generateSuggestions();
    }
  }
}

module.exports = new ChatService(); 