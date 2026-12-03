/**
 * Copy Trend Spotter Data Between Users
 * 
 * Copies all library videos, trends, briefs, and brand settings
 * from sourceUserId to target user emails
 */

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const SOURCE_USER_ID = 'act_1000000000000001';
const TARGET_EMAILS = ['hello@example brand.co', 'user@example.com'];

async function getOrCreateUser(email) {
  try {
    // Check if user exists
    let result = await pool.query(
      "SELECT * FROM users WHERE email = $1",
      [email.toLowerCase()]
    );

    if (result.rows.length > 0) {
      console.log(`✅ User ${email} already exists (ID: ${result.rows[0].id})`);
      return result.rows[0];
    }

    // Create new user
    result = await pool.query(
      `INSERT INTO users (email, name, status)
       VALUES ($1, $2, 'active')
       RETURNING *`,
      [email.toLowerCase(), email.split('@')[0]]
    );

    console.log(`✅ Created user ${email} (ID: ${result.rows[0].id})`);
    return result.rows[0];
  } catch (error) {
    console.error(`❌ Error getting/creating user ${email}:`, error);
    throw error;
  }
}

async function copyLibraryVideos(sourceUserId, targetUserId, videoIdMap) {
  try {
    // Get all videos from source user
    const sourceVideos = await pool.query(
      'SELECT * FROM t_trend_spotter_library WHERE user_id = $1',
      [sourceUserId]
    );

    console.log(`📹 Found ${sourceVideos.rows.length} videos to copy`);

    for (const video of sourceVideos.rows) {
      // Insert video with new user_id - use all columns from source
      const result = await pool.query(
        `INSERT INTO t_trend_spotter_library (
          user_id, source_url, platform, video_url,
          visual_description, text_overlay_description, audio_description, most_distinct_thing,
          apify_hashtags, apify_caption, apify_music_name, apify_music_author, apify_author_username,
          apify_metadata, apify_views, apify_likes, apify_comments, 
          apify_shares, apify_posted_date, trend_id, user_tags, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
        RETURNING id`,
        [
          targetUserId,
          video.source_url,
          video.platform,
          video.video_url,
          video.visual_description,
          video.text_overlay_description,
          video.audio_description,
          video.most_distinct_thing,
          video.apify_hashtags,
          video.apify_caption,
          video.apify_music_name,
          video.apify_music_author,
          video.apify_author_username,
          video.apify_metadata,
          video.apify_views,
          video.apify_likes,
          video.apify_comments,
          video.apify_shares,
          video.apify_posted_date,
          video.trend_id, // Will be updated later with new trend_id
          video.user_tags,
          video.created_at,
          video.updated_at || video.created_at
        ]
      );

      const newVideoId = result.rows[0].id;
      videoIdMap.set(video.id, newVideoId);
    }

    console.log(`✅ Copied ${sourceVideos.rows.length} videos for user ${targetUserId}`);
    return videoIdMap;
  } catch (error) {
    console.error('❌ Error copying library videos:', error);
    throw error;
  }
}

async function copyTrends(sourceUserId, targetUserId, trendIdMap) {
  try {
    // Get all trends from source user
    const sourceTrends = await pool.query(
      'SELECT * FROM t_trend_spotter_templates WHERE user_id = $1',
      [sourceUserId]
    );

    console.log(`📈 Found ${sourceTrends.rows.length} trends to copy`);

    for (const trend of sourceTrends.rows) {
      // Insert trend with new user_id - copy all columns
      const result = await pool.query(
        `INSERT INTO t_trend_spotter_templates (
          user_id, trend_name, pattern_strength, sound_tt, sound_ig,
          visual_style, emotional_arc, caption_template, hashtags, source_urls,
          video_count, status, hook, trend_type, trend_anchor, template,
          optimization_cues, why_it_works, difficulty_to_create, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
        RETURNING id`,
        [
          targetUserId,
          trend.trend_name,
          trend.pattern_strength,
          trend.sound_tt,
          trend.sound_ig,
          trend.visual_style,
          trend.emotional_arc,
          trend.caption_template,
          trend.hashtags,
          trend.source_urls,
          trend.video_count || 0, // Will be recalculated later
          trend.status,
          trend.hook,
          trend.trend_type,
          trend.trend_anchor,
          trend.template,
          trend.optimization_cues,
          trend.why_it_works,
          trend.difficulty_to_create,
          trend.created_at,
          trend.updated_at || trend.created_at
        ]
      );

      const newTrendId = result.rows[0].id;
      trendIdMap.set(trend.id, newTrendId);
    }

    console.log(`✅ Copied ${sourceTrends.rows.length} trends for user ${targetUserId}`);
    return trendIdMap;
  } catch (error) {
    console.error('❌ Error copying trends:', error);
    throw error;
  }
}

async function copyVideoTrendRelationships(videoIdMap, trendIdMap, targetUserId) {
  try {
    // Get all video-trend relationships from source
    const sourceRelations = await pool.query(
      `SELECT vt.*, l.user_id 
       FROM t_video_trends vt
       JOIN t_trend_spotter_library l ON vt.video_id = l.id
       WHERE l.user_id = $1`,
      [SOURCE_USER_ID]
    );

    console.log(`🔗 Found ${sourceRelations.rows.length} video-trend relationships to copy`);

    let copied = 0;
    for (const rel of sourceRelations.rows) {
      const newVideoId = videoIdMap.get(rel.video_id);
      const newTrendId = trendIdMap.get(rel.trend_id);

      if (newVideoId && newTrendId) {
        try {
          await pool.query(
            `INSERT INTO t_video_trends (video_id, trend_id)
             VALUES ($1, $2)
             ON CONFLICT (video_id, trend_id) DO NOTHING`,
            [newVideoId, newTrendId]
          );
          copied++;
        } catch (error) {
          console.warn(`⚠️ Skipped duplicate relationship: video ${newVideoId}, trend ${newTrendId}`);
        }
      }
    }

    console.log(`✅ Copied ${copied} video-trend relationships for user ${targetUserId}`);
  } catch (error) {
    console.error('❌ Error copying video-trend relationships:', error);
    throw error;
  }
}

async function copyBriefs(sourceUserId, targetUserId, trendIdMap) {
  try {
    // Get all briefs from source user
    const sourceBriefs = await pool.query(
      'SELECT * FROM t_content_board_briefs WHERE user_id = $1',
      [sourceUserId]
    );

    console.log(`📝 Found ${sourceBriefs.rows.length} briefs to copy`);

    for (const brief of sourceBriefs.rows) {
      // Map trend_id if it exists
      const newTrendId = brief.trend_id ? trendIdMap.get(brief.trend_id) : null;

      await pool.query(
        `INSERT INTO t_content_board_briefs (
          user_id, trend_id, angle, shots, caption, notes, 
          status, display_order, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          targetUserId,
          newTrendId,
          brief.angle,
          brief.shots,
          brief.caption,
          brief.notes,
          brief.status,
          brief.display_order,
          brief.created_at,
          brief.updated_at || brief.created_at
        ]
      );
    }

    console.log(`✅ Copied ${sourceBriefs.rows.length} briefs for user ${targetUserId}`);
  } catch (error) {
    console.error('❌ Error copying briefs:', error);
    throw error;
  }
}

async function copyBrandSettings(sourceUserId, targetUserId) {
  try {
    // Get brand settings from source user
    const sourceSettings = await pool.query(
      'SELECT * FROM t_brand_settings WHERE user_id = $1',
      [sourceUserId]
    );

    if (sourceSettings.rows.length === 0) {
      console.log(`ℹ️ No brand settings found for source user`);
      return;
    }

    console.log(`🎨 Found brand settings to copy`);

    for (const settings of sourceSettings.rows) {
      await pool.query(
        `INSERT INTO t_brand_settings (
          user_id, brand_name, brand_description, target_audience, content_themes, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (user_id) DO UPDATE SET
          brand_name = EXCLUDED.brand_name,
          brand_description = EXCLUDED.brand_description,
          target_audience = EXCLUDED.target_audience,
          content_themes = EXCLUDED.content_themes`,
        [
          targetUserId,
          settings.brand_name,
          settings.brand_description,
          settings.target_audience,
          settings.content_themes,
          settings.created_at
        ]
      );
    }

    console.log(`✅ Copied brand settings for user ${targetUserId}`);
  } catch (error) {
    console.error('❌ Error copying brand settings:', error);
    throw error;
  }
}

async function updateVideoTrendIds(videoIdMap, trendIdMap, targetUserId) {
  try {
    // Update trend_id in library videos to use new trend IDs
    for (const [oldVideoId, newVideoId] of videoIdMap.entries()) {
      // Get the old video's trend_id
      const oldVideo = await pool.query(
        'SELECT trend_id FROM t_trend_spotter_library WHERE id = $1',
        [oldVideoId]
      );

      if (oldVideo.rows.length > 0 && oldVideo.rows[0].trend_id) {
        const oldTrendId = oldVideo.rows[0].trend_id;
        const newTrendId = trendIdMap.get(oldTrendId);

        if (newTrendId) {
          await pool.query(
            'UPDATE t_trend_spotter_library SET trend_id = $1 WHERE id = $2',
            [newTrendId, newVideoId]
          );
        }
      }
    }

    console.log(`✅ Updated trend_id references in videos for user ${targetUserId}`);
  } catch (error) {
    console.error('❌ Error updating video trend IDs:', error);
    throw error;
  }
}

async function updateTrendVideoCounts(trendIdMap, targetUserId) {
  try {
    // Recalculate video_count for all copied trends
    for (const [oldTrendId, newTrendId] of trendIdMap.entries()) {
      const countResult = await pool.query(
        'SELECT COUNT(*) as count FROM t_video_trends WHERE trend_id = $1',
        [newTrendId]
      );
      const videoCount = parseInt(countResult.rows[0].count) || 0;

      await pool.query(
        'UPDATE t_trend_spotter_templates SET video_count = $1 WHERE id = $2',
        [videoCount, newTrendId]
      );
    }

    console.log(`✅ Updated video counts for trends for user ${targetUserId}`);
  } catch (error) {
    console.error('❌ Error updating trend video counts:', error);
    throw error;
  }
}

async function copyDataForUser(targetEmail) {
  console.log(`\n🔄 Starting data copy for ${targetEmail}...`);
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Get or create target user
    const targetUser = await getOrCreateUser(targetEmail);
    const targetUserId = targetUser.email; // Use email as userId for trend spotter

    // Maps to track ID translations
    const videoIdMap = new Map();
    const trendIdMap = new Map();

    // Copy data in order (dependencies first)
    await copyLibraryVideos(SOURCE_USER_ID, targetUserId, videoIdMap);
    await copyTrends(SOURCE_USER_ID, targetUserId, trendIdMap);
    await copyVideoTrendRelationships(videoIdMap, trendIdMap, targetUserId);
    await updateVideoTrendIds(videoIdMap, trendIdMap, targetUserId);
    await updateTrendVideoCounts(trendIdMap, targetUserId);
    await copyBriefs(SOURCE_USER_ID, targetUserId, trendIdMap);
    await copyBrandSettings(SOURCE_USER_ID, targetUserId);

    await client.query('COMMIT');
    console.log(`✅ Successfully copied all data for ${targetEmail}`);
    
    return {
      email: targetEmail,
      userId: targetUserId,
      videos: videoIdMap.size,
      trends: trendIdMap.size
    };
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(`❌ Error copying data for ${targetEmail}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  try {
    console.log('🚀 Starting Trend Spotter data copy...');
    console.log(`📋 Source User ID: ${SOURCE_USER_ID}`);
    console.log(`📋 Target Emails: ${TARGET_EMAILS.join(', ')}`);

    // Verify source user has data
    const sourceVideoCount = await pool.query(
      'SELECT COUNT(*) as count FROM t_trend_spotter_library WHERE user_id = $1',
      [SOURCE_USER_ID]
    );
    const sourceTrendCount = await pool.query(
      'SELECT COUNT(*) as count FROM t_trend_spotter_templates WHERE user_id = $1',
      [SOURCE_USER_ID]
    );
    const sourceBriefCount = await pool.query(
      'SELECT COUNT(*) as count FROM t_content_board_briefs WHERE user_id = $1',
      [SOURCE_USER_ID]
    );

    console.log(`\n📊 Source data summary:`);
    console.log(`   Videos: ${sourceVideoCount.rows[0].count}`);
    console.log(`   Trends: ${sourceTrendCount.rows[0].count}`);
    console.log(`   Briefs: ${sourceBriefCount.rows[0].count}`);

    if (parseInt(sourceVideoCount.rows[0].count) === 0) {
      console.log('⚠️ Warning: Source user has no videos. Continuing anyway...');
    }

    // Copy data for each target email
    const results = [];
    for (const email of TARGET_EMAILS) {
      const result = await copyDataForUser(email);
      results.push(result);
    }

    console.log('\n✅ Data copy complete! Summary:');
    results.forEach(r => {
      console.log(`   ${r.email}: ${r.videos} videos, ${r.trends} trends`);
    });

    process.exit(0);
  } catch (error) {
    console.error('❌ Fatal error:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();

