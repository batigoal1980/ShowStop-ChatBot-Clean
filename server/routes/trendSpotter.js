const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const { processTrendSpotterUrls } = require('../../scripts/process-trend-spotter-urls');
const apifyQueue = require('../../scripts/apify-queue-manager');
const EmailAuthService = require('../services/emailAuth');
const slackService = require('../services/slackService');
require('dotenv').config();

// Stripe SDK (for checking subscription status)
let stripe;
try {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (stripeKey) {
    stripe = require('stripe')(stripeKey);
  }
} catch (error) {
  // Stripe not available, will fall back to database only
  stripe = null;
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// In-memory job store (for tracking running jobs)
const jobStore = new Map();

// Initialize email auth service for admin checks
const emailAuth = new EmailAuthService();

function getSessionTokenFromRequest(req) {
  let sessionToken = req.cookies?.session_token;
  if (!sessionToken && req.headers.authorization) {
    const authHeader = req.headers.authorization;
    if (authHeader.startsWith('Bearer ')) {
      sessionToken = authHeader.substring(7);
    } else {
      sessionToken = authHeader;
    }
  }
  return sessionToken || null;
}

/**
 * Helper function to check if a user is admin based on session token
 */
async function isAdminUser(req) {
  try {
    const sessionToken = getSessionTokenFromRequest(req);
    if (!sessionToken) {
      return false;
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    return user && user.isAdmin === true;
  } catch (error) {
    console.error('Error checking admin status:', error);
    return false;
  }
}

/**
 * Helper function to check if user has exceeded free tier limits
 * Returns { exceeded: boolean, reason: string, videoCount: number, ideaCount: number }
 */
async function checkUserLimits(userId) {
  try {
    console.log('🔍 Checking user limits for userId:', userId);
    
    // Whitelist: users who bypass limits
    const whitelistedEmails = (process.env.WHITELISTED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const userEmail = typeof userId === 'string' && userId.includes('@') ? userId : null;
    
    if (userEmail && whitelistedEmails.includes(userEmail.toLowerCase())) {
      console.log('✅ User is whitelisted, bypassing limits');
      return { exceeded: false, reason: null, videoCount: 0, ideaCount: 0, hasPaid: true };
    }
    
    // userId can be either an email string or numeric ID
    // First, try to find user by email (if userId is an email) or by ID
    let userResult;
    const isEmail = typeof userId === 'string' && userId.includes('@');
    
    if (isEmail) {
      // userId is an email, find user by email
      userResult = await pool.query(
        'SELECT id, has_paid, next_billing_date, stripe_customer_id, is_designer_partner, designer_partner_benefits_until, created_at FROM users WHERE email = $1',
        [userId]
      );
    } else {
      // userId is numeric ID
      userResult = await pool.query(
        'SELECT id, has_paid, next_billing_date, stripe_customer_id, is_designer_partner, designer_partner_benefits_until, created_at FROM users WHERE id = $1',
        [parseInt(userId)]
      );
    }
    
    if (userResult.rows.length === 0) {
      console.log('   ⚠️ User not found in users table, checking limits anyway');
      // User might not exist in users table yet, but might have videos/ideas
      // Continue with limit check using the userId as-is (email string)
      const hasPaid = false;
      
      // Count videos in library (user_id is VARCHAR, can be email)
      // Exclude hidden items for non-paying users
      const videoResult = await pool.query(
        'SELECT COUNT(*) as count FROM t_trend_spotter_library WHERE user_id = $1 AND (is_hidden = false OR is_hidden IS NULL)',
        [userId]
      );
      const videoCount = parseInt(videoResult.rows[0].count || 0);
      
      // Count ideas created today (briefs with status 'ideas')
      // Exclude hidden items for non-paying users
      const ideaResult = await pool.query(
        'SELECT COUNT(*) as count FROM t_content_board_briefs WHERE user_id = $1 AND status = $2 AND (is_hidden = false OR is_hidden IS NULL) AND created_at >= CURRENT_DATE',
        [userId, 'ideas']
      );
      let ideaCountFromBriefs = parseInt(ideaResult.rows[0].count || 0);
      let generatedCount = 0;
      try {
        const genResult = await pool.query(
          'SELECT COALESCE(ideas_generated, 0) AS count FROM t_daily_idea_generations WHERE user_id = $1 AND generation_date = CURRENT_DATE',
          [userId]
        );
        generatedCount = parseInt(genResult.rows[0]?.count || 0);
      } catch (e) { /* table may not exist */ }
      const ideaCount = ideaCountFromBriefs + generatedCount;
      console.log(`   📊 Daily idea count query for userId="${userId}": ${ideaCountFromBriefs} from board + ${generatedCount} generated = ${ideaCount} total`);
      
      console.log(`📊 User limits check (no user record): videos=${videoCount}/30, daily ideas=${ideaCount}/5`);
      
      // Check both limits - return both if both are exceeded
      const videoLimitExceeded = videoCount >= 30;
      const ideaLimitExceeded = ideaCount >= 5;
      
      if (videoLimitExceeded || ideaLimitExceeded) {
        // Determine primary reason (prefer idea_limit if both are exceeded)
        const primaryReason = ideaLimitExceeded ? 'idea_limit' : 'video_limit';
        const primaryLimit = ideaLimitExceeded ? 5 : 30;
        
        // Calculate when limit resets (tomorrow at midnight)
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(0, 0, 0, 0);
        
        return { 
          exceeded: true, 
          reason: primaryReason,
          videoLimitExceeded: videoLimitExceeded,
          ideaLimitExceeded: ideaLimitExceeded,
          videoCount, 
          ideaCount, 
          videoLimit: 30,
          ideaLimit: 5,
          ideaLimitType: 'daily',
          limitResetsAt: tomorrow.toISOString(),
          limit: primaryLimit,
          hasPaid: false 
        };
      }
      
        return { 
        exceeded: false, 
        reason: null, 
        videoLimitExceeded: false,
        ideaLimitExceeded: false,
          videoCount, 
          ideaCount, 
        videoLimit: 30,
        ideaLimit: 5,
        ideaLimitType: 'daily',
          hasPaid: false 
        };
      }
      
    let actualHasPaid = userResult.rows[0].has_paid === true;
    let actualNextBillingDate = userResult.rows[0].next_billing_date;
    const numericUserId = userResult.rows[0].id;
    const stripeCustomerId = userResult.rows[0].stripe_customer_id;
    const isDesignerPartner = userResult.rows[0].is_designer_partner === true;
    const designerPartnerBenefitsUntil = userResult.rows[0].designer_partner_benefits_until;
    
    // Check if user is a designer partner with active benefits
    let hasDesignerPartnerBenefits = false;
    if (isDesignerPartner && designerPartnerBenefitsUntil) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const benefitsDate = new Date(designerPartnerBenefitsUntil);
      benefitsDate.setHours(0, 0, 0, 0);
      hasDesignerPartnerBenefits = today <= benefitsDate;
      
      if (hasDesignerPartnerBenefits) {
        console.log(`✅ User is designer partner with active benefits until ${designerPartnerBenefitsUntil}, bypassing limits`);
        return { exceeded: false, reason: null, videoCount: 0, ideaCount: 0, hasPaid: true, isDesignerPartner: true };
      } else {
        console.log(`⚠️ User is designer partner but benefits expired on ${designerPartnerBenefitsUntil}`);
      }
    }
    
    // Check actual Stripe subscription status to verify database status (like payment.js does)
    if (stripeCustomerId && stripe) {
      try {
        const subscriptions = await stripe.subscriptions.list({
          customer: stripeCustomerId,
          status: 'all',
          limit: 100
        });
        
        const activeSubscriptions = subscriptions.data.filter(sub => 
          sub.status === 'active' || sub.status === 'trialing'
        );
        
        if (activeSubscriptions.length > 0) {
          const latestSubscription = activeSubscriptions.reduce((latest, sub) => {
            if (!latest) return sub;
            const latestEnd = latest.current_period_end || 0;
            const subEnd = sub.current_period_end || 0;
            return subEnd > latestEnd ? sub : latest;
          }, null);
          
          // Check if subscription is scheduled to cancel
          if (latestSubscription.cancel_at_period_end === true) {
            actualHasPaid = false; // Subscription is cancelled (grace period)
          } else {
            actualHasPaid = latestSubscription.status === 'active' || latestSubscription.status === 'trialing';
          }
          
          if (latestSubscription.current_period_end) {
            const billingDate = new Date(latestSubscription.current_period_end * 1000);
            actualNextBillingDate = billingDate.toISOString().split('T')[0];
          }
        } else {
          actualHasPaid = false;
        }
      } catch (error) {
        console.warn('   ⚠️ Error checking Stripe subscription status in checkUserLimits:', error.message);
        // Fall back to database status
      }
    }
    
    // Check if user has access (paid OR within grace period)
      const today = new Date();
      today.setHours(0, 0, 0, 0);
    let hasAccess = actualHasPaid === true;
    let gracePeriodActive = false;
    let gracePeriodDays = null;
    
    if (!hasAccess && actualNextBillingDate) {
      const billingDate = new Date(actualNextBillingDate);
      billingDate.setHours(0, 0, 0, 0);
      gracePeriodActive = today <= billingDate;
      
      if (gracePeriodActive) {
        hasAccess = true;
        gracePeriodDays = Math.ceil((billingDate - today) / (1000 * 60 * 60 * 24));
      }
    }
    
    // Log the status
    console.log(`   📊 Payment status: hasPaid=${actualHasPaid}, hasAccess=${hasAccess}, gracePeriodActive=${gracePeriodActive}, gracePeriodDays=${gracePeriodDays}`);
    
    // If user has access (paid or grace period), no limits
    if (hasAccess) {
      return { 
        exceeded: false, 
        reason: null, 
        videoCount: 0, 
        ideaCount: 0, 
        hasPaid: actualHasPaid,
        hasAccess: hasAccess,
        gracePeriodActive: gracePeriodActive,
        gracePeriodDays: gracePeriodDays
      };
    }
    
    // First 7 days unlimited for new users (count from account created_at)
    let first7DaysUnlimited = false;
    let unlimitedDaysLeft = 0;
    let unlimitedPeriodEndAt = null;
    const userCreatedAt = userResult.rows[0].created_at;
    if (userCreatedAt) {
      const created = new Date(userCreatedAt);
      const now = new Date();
      const daysSinceCreated = (now.getTime() - created.getTime()) / 86400000;
      if (daysSinceCreated < 7) {
        first7DaysUnlimited = true;
        // Use floor so we never show 8; cap at 7 (e.g. clock skew can make ceil(7 - small) = 8)
        unlimitedDaysLeft = Math.min(7, Math.max(0, Math.floor(7 - daysSinceCreated)));
        unlimitedPeriodEndAt = new Date(created.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
        console.log(`   🎉 First 7 days unlimited: ${unlimitedDaysLeft} days left`);
      }
    }
    
    // Count videos in library
    // user_id in t_trend_spotter_library is VARCHAR, stores email strings
    // Use the original userId (email) for counting
    // Exclude hidden items for non-paying users
    const videoResult = await pool.query(
      hasAccess
        ? 'SELECT COUNT(*) as count FROM t_trend_spotter_library WHERE user_id = $1'
        : 'SELECT COUNT(*) as count FROM t_trend_spotter_library WHERE user_id = $1 AND (is_hidden = false OR is_hidden IS NULL)',
      [userId]
    );
    const videoCount = parseInt(videoResult.rows[0].count || 0);
    
    // Count ideas created today (briefs with status 'ideas')
    // user_id in t_content_board_briefs is VARCHAR, stores email strings
    // Use the original userId (email) for counting
    // Exclude hidden items for non-paying users
    const ideaResult = await pool.query(
      hasAccess
        ? 'SELECT COUNT(*) as count FROM t_content_board_briefs WHERE user_id = $1 AND status = $2 AND created_at >= CURRENT_DATE'
        : 'SELECT COUNT(*) as count FROM t_content_board_briefs WHERE user_id = $1 AND status = $2 AND (is_hidden = false OR is_hidden IS NULL) AND created_at >= CURRENT_DATE',
      [userId, 'ideas']
    );
    let ideaCountFromBriefs = parseInt(ideaResult.rows[0].count || 0);
    // Also count ideas generated today via generate-ideas / generate-ideas-from-video (even if not added to board)
    let generatedCount = 0;
    try {
      const genResult = await pool.query(
        'SELECT COALESCE(ideas_generated, 0) AS count FROM t_daily_idea_generations WHERE user_id = $1 AND generation_date = CURRENT_DATE',
        [userId]
      );
      generatedCount = parseInt(genResult.rows[0]?.count || 0);
    } catch (e) {
      // Table may not exist yet if migration not run
    }
    const ideaCount = ideaCountFromBriefs + generatedCount;
    console.log(`   📊 Daily idea count query for userId="${userId}": ${ideaCountFromBriefs} ideas from board + ${generatedCount} generated today = ${ideaCount} total`);
    
    console.log(`📊 User limits check: videos=${videoCount}/30, daily ideas=${ideaCount}/5, hasPaid=${actualHasPaid}, hasAccess=${hasAccess}, first7DaysUnlimited=${first7DaysUnlimited}`);
    
    // Check both limits - return both if both are exceeded (first 7 days = no idea limit)
    const videoLimitExceeded = videoCount >= 30;
    const ideaLimitExceeded = !first7DaysUnlimited && ideaCount >= 5;
    
    if (videoLimitExceeded || ideaLimitExceeded) {
      // Determine primary reason (prefer idea_limit if both are exceeded, since it's more restrictive)
      const primaryReason = ideaLimitExceeded ? 'idea_limit' : 'video_limit';
      const primaryLimit = ideaLimitExceeded ? 5 : 30;
      
      console.log(`🚫 Limits exceeded! Video: ${videoLimitExceeded}, Idea: ${ideaLimitExceeded}, Primary: ${primaryReason}`);
      
      // Calculate when limit resets (tomorrow at midnight)
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(0, 0, 0, 0);
      
      return { 
        exceeded: true, 
        reason: primaryReason, // Primary reason for backward compatibility
        videoLimitExceeded: videoLimitExceeded, // New: explicit flag for video limit
        ideaLimitExceeded: ideaLimitExceeded, // New: explicit flag for idea limit
        videoCount, 
        ideaCount, 
        videoLimit: 30,
        ideaLimit: 5,
        ideaLimitType: 'daily',
        limitResetsAt: tomorrow.toISOString(),
        limit: primaryLimit, // Keep for backward compatibility
        hasPaid: actualHasPaid,
        hasAccess: hasAccess,
        gracePeriodActive: gracePeriodActive,
        gracePeriodDays: gracePeriodDays,
        first7DaysUnlimited,
        unlimitedDaysLeft,
        unlimitedPeriodEndAt
      };
    }
    
    console.log('✅ User within limits');
      return { 
      exceeded: false, 
      reason: null, 
      videoLimitExceeded: false,
      ideaLimitExceeded: false,
        videoCount, 
        ideaCount, 
      videoLimit: 30,
      ideaLimit: 5,
      ideaLimitType: 'daily',
      hasPaid: actualHasPaid,
      hasAccess: hasAccess,
      gracePeriodActive: gracePeriodActive,
      gracePeriodDays: gracePeriodDays,
      first7DaysUnlimited,
      unlimitedDaysLeft,
      unlimitedPeriodEndAt
    };
  } catch (error) {
    console.error('Error checking user limits:', error);
    return { exceeded: true, reason: 'error', videoCount: 0, ideaCount: 0 };
  }
}

/**
 * Find existing trend by same name for user (case-insensitive).
 * Returns { id } or null.
 */
async function findExistingTrendByName(userId, trendName) {
  const r = await pool.query(
    `SELECT id FROM t_trend_spotter_templates
     WHERE user_id = $1 AND LOWER(TRIM(trend_name)) = LOWER(TRIM($2))
     LIMIT 1`,
    [userId, trendName]
  );
  return r.rows[0] ? { id: r.rows[0].id } : null;
}

/**
 * Find existing trend that has exactly the same set of library video IDs (same evidence).
 * Returns { id } or null.
 */
async function findExistingTrendByVideoIds(userId, videoIds) {
  if (!videoIds || videoIds.length < 3) return null;
  const r = await pool.query(
    `SELECT t.id FROM t_trend_spotter_templates t
     INNER JOIN t_video_trends vt ON vt.trend_id = t.id
     WHERE t.user_id = $1 AND vt.video_id = ANY($2::int[])
     GROUP BY t.id
     HAVING COUNT(DISTINCT vt.video_id) = $3
       AND (SELECT COUNT(*) FROM t_video_trends WHERE trend_id = t.id) = $3
     LIMIT 1`,
    [userId, videoIds, videoIds.length]
  );
  return r.rows[0] ? { id: r.rows[0].id } : null;
}

/**
 * POST /api/trend-spotter/library/refresh
 * Refresh/reprocess existing videos in library to update Apify metadata
 */
router.post('/library/refresh', async (req, res) => {
  try {
    const { videoIds, userId } = req.body;
    
    if (!videoIds || !Array.isArray(videoIds) || videoIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide video IDs to refresh'
      });
    }
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Get videos from library
    const videoResult = await pool.query(
      'SELECT source_url FROM t_trend_spotter_library WHERE id = ANY($1) AND user_id = $2',
      [videoIds, userId]
    );
    
    if (videoResult.rows.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No valid videos found'
      });
    }
    
    // Extract URLs
    const urls = videoResult.rows.map(v => v.source_url);
    
    // Generate job ID
    const jobId = `refresh_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    
    // Process URLs and update library (this will update existing records)
    processTrendSpotterUrls(urls, userId, true, null)
      .then(result => {
        console.log(`✅ Refreshed ${result.libraryCount} videos`);
      })
      .catch(error => {
        console.error('Error refreshing videos:', error);
      });
    
    res.json({
      success: true,
      jobId: jobId,
      message: 'Video refresh started',
      videoCount: urls.length
    });
  } catch (error) {
    console.error('Error refreshing videos:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to refresh videos'
    });
  }
});

/**
 * POST /api/trend-spotter/library/add
 * Add videos to library (manual add)
 */
router.post('/library/add', async (req, res) => {
  try {
    const { urls, userId } = req.body;
    
    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least one URL'
      });
    }
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if user has exceeded limits (skip for admin)
    // Block processing if limit exceeded (same as idea creation)
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      const limits = await checkUserLimits(userId);
      console.log(`🔍 Manual add - Limits check result:`, limits);
      
      // Check for video limit exceeded - block if exceeded
      if (limits.exceeded && (limits.reason === 'video_limit' || limits.videoLimitExceeded)) {
        console.log(`🚫 Video limit exceeded for user ${userId} (${limits.videoCount}/30). Blocking video addition.`);
        return res.status(403).json({
          success: false,
          error: 'video_limit_exceeded',
          message: 'You have reached the free tier limit of 30 videos. Please upgrade to continue adding videos.',
          videoCount: limits.videoCount,
          limit: 30,
          requiresPayment: true
        });
      }
    }
    
    // Validate URLs
    const validUrls = urls.filter(url => {
      const trimmed = url.trim();
      return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
    });
    
    if (validUrls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide valid TikTok or Instagram URLs'
      });
    }
    
    // Process URLs and add to library (this will download and analyze)
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    
    // Store job status
    jobStore.set(jobId, {
      id: jobId,
      status: 'running',
      urls: validUrls,
      videoCount: validUrls.length,
      progress: 0,
      createdAt: new Date(),
      userId: userId,
      type: 'library_add'
    });
    
    // Process in background
    processTrendSpotterUrls(validUrls, userId, true) // true = add to library
      .then(result => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'completed';
          job.libraryCount = result.libraryCount || 0;
          job.failedCount = result.failedCount || 0;
          if (result.libraryVideoIds && result.libraryVideoIds.length > 0) {
            job.libraryVideoIds = result.libraryVideoIds;
          }
          job.completedAt = new Date();
          job.progress = 100;
          jobStore.set(jobId, job);
        }
      })
      .catch(error => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'failed';
          job.error = error.message;
          job.completedAt = new Date();
          jobStore.set(jobId, job);
        }
      });
    
    const estimatedTimeSeconds = validUrls.length * 90; // 1.5 minutes (90 seconds) per video
    res.json({
      success: true,
      jobId: jobId,
      message: 'Adding videos to library',
      videoCount: validUrls.length,
      estimatedTime: estimatedTimeSeconds // 1.5 minutes per video
    });
  } catch (error) {
    console.error('Error adding videos to library:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to add videos to library'
    });
  }
});

/**
 * GET /api/trend-spotter/user-limits
 * Get user's current limits status
 */
router.get('/user-limits', async (req, res) => {
  try {
    const { userId } = req.query;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    const limits = await checkUserLimits(userId);
    
    return res.json({
      success: true,
      limits: {
        videoCount: limits.videoCount,
        ideaCount: limits.ideaCount,
        hasPaid: limits.hasPaid,
        hasAccess: limits.hasAccess !== undefined ? limits.hasAccess : limits.hasPaid, // Backward compatibility
        gracePeriodActive: limits.gracePeriodActive || false,
        gracePeriodDays: limits.gracePeriodDays || null,
        exceeded: limits.exceeded,
        reason: limits.reason,
        videoLimitExceeded: limits.videoLimitExceeded || false,
        ideaLimitExceeded: limits.ideaLimitExceeded || false,
        videoLimit: limits.videoLimit || 30,
        ideaLimit: limits.ideaLimit || 5,
        ideaLimitType: limits.ideaLimitType || 'daily',
        limitResetsAt: limits.limitResetsAt || null,
        first7DaysUnlimited: limits.first7DaysUnlimited || false,
        unlimitedDaysLeft: limits.unlimitedDaysLeft != null ? limits.unlimitedDaysLeft : 0,
        unlimitedPeriodEndAt: limits.unlimitedPeriodEndAt || null
      }
    });
  } catch (error) {
    console.error('Error getting user limits:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to get user limits'
    });
  }
});

/**
 * POST /api/trend-spotter/waitlist/trend-pro-chat
 * Signed-in users only: record interest in Trend Pro (chat + deeper insights after IG connect).
 */
router.post('/waitlist/trend-pro-chat', async (req, res) => {
  try {
    const sessionToken = getSessionTokenFromRequest(req);
    if (!sessionToken) {
      return res.status(401).json({ success: false, error: 'Not authenticated' });
    }
    const sessionUser = await emailAuth.getSessionUser(sessionToken);
    if (!sessionUser || !sessionUser.email) {
      return res.status(401).json({ success: false, error: 'Not authenticated' });
    }
    const email = String(sessionUser.email).toLowerCase().trim();
    const uid = sessionUser.id != null ? parseInt(sessionUser.id, 10) : null;

    const ins = await pool.query(
      `INSERT INTO t_trend_pro_chat_waitlist (email, user_id, feature_key)
       VALUES ($1, $2, 'trend_pro_chat_v1')
       ON CONFLICT (email, feature_key) DO NOTHING
       RETURNING id`,
      [email, Number.isFinite(uid) ? uid : null]
    );
    const added = ins.rows.length > 0;
    return res.json({
      success: true,
      alreadyOnList: !added,
      email
    });
  } catch (error) {
    console.error('trend-pro-chat waitlist error:', error);
    if (error.code === '42P01') {
      return res.status(503).json({
        success: false,
        error: 'Waitlist is not set up yet. Run scripts/migrations/add-trend-pro-chat-waitlist.sql on the database.'
      });
    }
    return res.status(500).json({ success: false, error: 'Failed to join waitlist' });
  }
});

/**
 * GET /api/trend-spotter/library
 * Get user's video library
 * When userId is provided (including admin "view as"), return only that user's data.
 * Anneliese/hello see only their own; admin viewing as X sees only X's.
 */
router.get('/library', async (req, res) => {
  try {
    const { userId, page = 1, limit = 20 } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Filter by userId whenever it's provided (regular user or admin "view as")
    const filterByUser = !!userId;
    
    // Parse pagination parameters
    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 20;
    const offset = (pageNum - 1) * limitNum;
    
    // Get videos: scope to user when userId provided, else admin sees all
    const query = filterByUser
      ? `SELECT 
          l.*,
          COALESCE(
            json_agg(
              json_build_object(
                'id', t.id,
                'trend_name', t.trend_name,
                'status', t.status
              )
              ORDER BY t.trend_name
            ) FILTER (WHERE t.id IS NOT NULL),
            '[]'::json
          ) as trends
         FROM t_trend_spotter_library l
         LEFT JOIN t_video_trends vt ON l.id = vt.video_id
         LEFT JOIN t_trend_spotter_templates t ON vt.trend_id = t.id
         WHERE l.user_id = $3 
         GROUP BY l.id
         ORDER BY l.created_at DESC
         LIMIT $1 OFFSET $2`
      : `SELECT 
          l.*,
          COALESCE(
            json_agg(
              json_build_object(
                'id', t.id,
                'trend_name', t.trend_name,
                'status', t.status
              )
              ORDER BY t.trend_name
            ) FILTER (WHERE t.id IS NOT NULL),
            '[]'::json
          ) as trends
         FROM t_trend_spotter_library l
         LEFT JOIN t_video_trends vt ON l.id = vt.video_id
         LEFT JOIN t_trend_spotter_templates t ON vt.trend_id = t.id
         GROUP BY l.id
         ORDER BY l.created_at DESC
         LIMIT $1 OFFSET $2`;
    
    // Check if target user has paid (for hidden items) when we're scoping to a user
    let hasAccess = false;
    if (filterByUser && userId) {
      try {
        const userResult = await pool.query(
          'SELECT has_paid, next_billing_date FROM users WHERE email = $1 OR id::text = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          const { has_paid, next_billing_date } = userResult.rows[0];
          hasAccess = has_paid === true;
          if (!hasAccess && next_billing_date) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const billingDate = new Date(next_billing_date);
            billingDate.setHours(0, 0, 0, 0);
            hasAccess = today <= billingDate;
          }
        }
      } catch (err) {
        console.warn('Error checking user access for library filter:', err);
      }
    }
    
    // Filter out hidden items for non-paying users (when scoped to a user)
    let finalQuery = query;
    if (filterByUser && !hasAccess) {
      finalQuery = query.replace(
        'WHERE l.user_id = $3',
        'WHERE l.user_id = $3 AND (l.is_hidden = false OR l.is_hidden IS NULL)'
      );
    }
    
    const countQuery = filterByUser
      ? `SELECT COUNT(DISTINCT l.id) as total FROM t_trend_spotter_library l WHERE l.user_id = $1${!hasAccess ? ' AND (l.is_hidden = false OR l.is_hidden IS NULL)' : ''}`
      : `SELECT COUNT(DISTINCT l.id) as total FROM t_trend_spotter_library l`;
    
    const countResult = await pool.query(countQuery, filterByUser ? [userId] : []);
    const total = parseInt(countResult.rows[0].total) || 0;
    
    const result = await pool.query(finalQuery, filterByUser ? [limitNum, offset, userId] : [limitNum, offset]);
    
    // Transform results to include trend_id for backward compatibility (first trend if any)
    const videos = result.rows.map(v => ({
      ...v,
      trend_id: v.trends && v.trends.length > 0 ? v.trends[0].id : null,
      trend_name: v.trends && v.trends.length > 0 ? v.trends[0].trend_name : null
    }));
    
    res.json({
      success: true,
      videos: videos,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: total,
        hasMore: offset + videos.length < total
      }
    });
  } catch (error) {
    console.error('Error fetching library:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch library'
    });
  }
});

/**
 * PUT /api/trend-spotter/library/:id/trends
 * Assign multiple trends to a library video (replaces existing assignments)
 */
router.put('/library/:id/trends', async (req, res) => {
  try {
    const { id } = req.params;
    const { trendIds } = req.body; // Array of trend IDs
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Verify video belongs to user (or admin can access any)
    const videoCheck = await pool.query(
      isAdmin
        ? 'SELECT id FROM t_trend_spotter_library WHERE id = $1'
        : 'SELECT id FROM t_trend_spotter_library WHERE id = $1 AND user_id = $2',
      isAdmin ? [id] : [id, userId]
    );
    
    if (videoCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Video not found or unauthorized'
      });
    }
    
    // Verify all trends exist and are either approved (shareable) or belong to user/admin
    // Regular users can assign videos to approved trends (shareable), but only owner/admin can add to pending/draft
    if (!trendIds || trendIds.length === 0) {
      // Allow removing all trends
      trendIds = [];
    } else {
      const trendCheck = await pool.query(
        isAdmin
          ? 'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = ANY($1)'
          : 'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = ANY($1) AND (status = \'approved\' OR user_id = $2)',
        isAdmin ? [trendIds] : [trendIds, userId]
      );
      
      if (trendCheck.rows.length !== trendIds.length) {
        return res.status(404).json({
          success: false,
          error: 'One or more trends not found or unauthorized. Only approved trends are shareable.'
        });
      }
      
      // For non-approved trends, only owner or admin can add videos
      const unauthorizedTrends = trendCheck.rows.filter(t => !isAdmin && t.status !== 'approved' && t.user_id !== userId);
      if (unauthorizedTrends.length > 0) {
        return res.status(403).json({
          success: false,
          error: 'Only the trend owner or admin can add videos to pending/draft trends'
        });
      }
    }
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Get old trend IDs BEFORE deleting (so we can update their counts later)
      const oldTrendIdsResult = await client.query(
        'SELECT DISTINCT trend_id FROM t_video_trends WHERE video_id = $1',
        [id]
      );
      const oldTrendIds = oldTrendIdsResult.rows.map(r => r.trend_id);
      
      // Remove all existing trend assignments
      await client.query(
        'DELETE FROM t_video_trends WHERE video_id = $1',
        [id]
      );
      
      // Add new trend assignments
      const newTrendIds = trendIds && Array.isArray(trendIds) ? trendIds.filter(tid => tid !== null && tid !== undefined) : [];
      if (newTrendIds.length > 0) {
        for (const trendId of newTrendIds) {
          await client.query(
            'INSERT INTO t_video_trends (video_id, trend_id) VALUES ($1, $2) ON CONFLICT (video_id, trend_id) DO NOTHING',
            [id, trendId]
          );
        }
      }
      
      // Update legacy trend_id column for backward compatibility (first trend if any)
      const firstTrendId = newTrendIds.length > 0 ? newTrendIds[0] : null;
      await client.query(
        'UPDATE t_trend_spotter_library SET trend_id = $1 WHERE id = $2',
        [firstTrendId, id]
      );
      
      // Update video_count for all affected trends (old ones that were removed + new ones that were added)
      const allAffectedTrendIds = [...new Set([...oldTrendIds, ...newTrendIds])];
      
      // Recalculate video_count for each affected trend
      for (const trendId of allAffectedTrendIds) {
        const countResult = await client.query(
          'SELECT COUNT(*) as count FROM t_video_trends WHERE trend_id = $1',
          [trendId]
        );
        const videoCount = parseInt(countResult.rows[0].count) || 0;
        await client.query(
          'UPDATE t_trend_spotter_templates SET video_count = $1 WHERE id = $2',
          [videoCount, trendId]
        );
      }
      
      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Trends assigned'
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error assigning trends:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to assign trends'
    });
  }
});

/**
 * PUT /api/trend-spotter/library/:id/trend
 * Assign a single trend to a library video (legacy endpoint, now adds to existing)
 */
router.put('/library/:id/trend', async (req, res) => {
  try {
    const { id } = req.params;
    const { trendId } = req.body;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    if (!trendId) {
      return res.status(400).json({
        success: false,
        error: 'Trend ID required'
      });
    }
    
    // Verify video belongs to user (or admin can access any)
    const videoCheck = await pool.query(
      isAdmin
        ? 'SELECT id FROM t_trend_spotter_library WHERE id = $1'
        : 'SELECT id FROM t_trend_spotter_library WHERE id = $1 AND user_id = $2',
      [id, userId]
    );
    
    if (videoCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Video not found or unauthorized'
      });
    }
    
    // Verify trend exists and is either approved (shareable) or belongs to user/admin
    // Regular users can assign videos to approved trends, but only owner/admin can add to pending/draft
    const trendCheck = await pool.query(
      isAdmin
        ? 'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = $1'
        : 'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = $1 AND (status = \'approved\' OR user_id = $2)',
      isAdmin ? [trendId] : [trendId, userId]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found or unauthorized'
      });
    }
    
    const trend = trendCheck.rows[0];
    // For non-approved trends, only owner or admin can add videos
    if (!isAdmin && trend.status !== 'approved' && trend.user_id !== userId) {
      return res.status(403).json({
        success: false,
        error: 'Only the trend owner or admin can add videos to this trend'
      });
    }
    
      // Add trend assignment (will ignore if already exists due to UNIQUE constraint)
      await pool.query(
        'INSERT INTO t_video_trends (video_id, trend_id) VALUES ($1, $2) ON CONFLICT (video_id, trend_id) DO NOTHING',
        [id, trendId]
      );
      
      // Update legacy trend_id column for backward compatibility if it's null
      await pool.query(
        `UPDATE t_trend_spotter_library 
         SET trend_id = COALESCE(trend_id, $1) 
         WHERE id = $2 AND trend_id IS NULL`,
        [trendId, id]
      );
      
      // Update video_count for the trend
      const countResult = await pool.query(
        'SELECT COUNT(*) as count FROM t_video_trends WHERE trend_id = $1',
        [trendId]
      );
      const videoCount = parseInt(countResult.rows[0].count) || 0;
      await pool.query(
        'UPDATE t_trend_spotter_templates SET video_count = $1 WHERE id = $2',
        [videoCount, trendId]
      );
      
      res.json({
        success: true,
        message: 'Trend assigned'
      });
  } catch (error) {
    console.error('Error assigning trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to assign trend'
    });
  }
});

/**
 * DELETE /api/trend-spotter/trends/:trendId/videos/:videoId
 * Remove a video from a trend (only trend owner or admin can do this)
 */
router.delete('/trends/:trendId/videos/:videoId', async (req, res) => {
  try {
    const { trendId, videoId } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if trend exists and get owner info
    const trendCheck = await pool.query(
      'SELECT id, user_id, status FROM t_trend_spotter_templates WHERE id = $1',
      [trendId]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    const trend = trendCheck.rows[0];
    
    // Only trend owner or admin can remove videos
    // user_id is stored as VARCHAR (email), so compare as strings
    if (!isAdmin && trend.user_id !== userId) {
      return res.status(403).json({
        success: false,
        error: 'Only the trend owner or admin can remove videos from this trend'
      });
    }
    
    // Check if video exists
    const videoCheck = await pool.query(
      'SELECT id FROM t_trend_spotter_library WHERE id = $1',
      [videoId]
    );
    
    if (videoCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Video not found'
      });
    }
    
    // Remove the video-trend relationship
    await pool.query(
      'DELETE FROM t_video_trends WHERE video_id = $1 AND trend_id = $2',
      [videoId, trendId]
    );
    
    // Update legacy trend_id column if it matches this trend
    await pool.query(
      `UPDATE t_trend_spotter_library 
       SET trend_id = NULL 
       WHERE id = $1 AND trend_id = $2`,
      [videoId, trendId]
    );
    
    // Update video_count for the trend
    const countResult = await pool.query(
      'SELECT COUNT(*) as count FROM t_video_trends WHERE trend_id = $1',
      [trendId]
    );
    const videoCount = parseInt(countResult.rows[0].count) || 0;
    await pool.query(
      'UPDATE t_trend_spotter_templates SET video_count = $1 WHERE id = $2',
      [videoCount, trendId]
    );
    
    res.json({
      success: true,
      message: 'Video removed from trend',
      videoCount
    });
  } catch (error) {
    console.error('Error removing video from trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to remove video from trend'
    });
  }
});

/**
 * PUT /api/trend-spotter/library/:id/tags
 * Update tags for a library video
 */
router.put('/library/:id/tags', async (req, res) => {
  try {
    const { id } = req.params;
    const { tags } = req.body;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    await pool.query(
      isAdmin
        ? 'UPDATE t_trend_spotter_library SET user_tags = $1 WHERE id = $2'
        : 'UPDATE t_trend_spotter_library SET user_tags = $1 WHERE id = $2 AND user_id = $3',
      isAdmin ? [tags || [], id] : [tags || [], id, userId]
    );
    
    res.json({
      success: true,
      message: 'Tags updated'
    });
  } catch (error) {
    console.error('Error updating tags:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update tags'
    });
  }
});

/**
 * PUT /api/trend-spotter/library/:id/comments
 * Update comments for a library video
 */
router.put('/library/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const { comments } = req.body;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    await pool.query(
      isAdmin
        ? 'UPDATE t_trend_spotter_library SET user_comments = $1 WHERE id = $2'
        : 'UPDATE t_trend_spotter_library SET user_comments = $1 WHERE id = $2 AND user_id = $3',
      isAdmin ? [comments || null, id] : [comments || null, id, userId]
    );
    
    res.json({
      success: true,
      message: 'Comments updated'
    });
  } catch (error) {
    console.error('Error updating comments:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update comments'
    });
  }
});

/**
 * POST /api/trend-spotter/submit
 * Submit a new trend (requires minimum 3 videos)
 */
router.post('/submit', async (req, res) => {
  try {
    const { videoIds, userId, trendName } = req.body;
    
    if (!videoIds || !Array.isArray(videoIds) || videoIds.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least 3 videos to create a trend'
      });
    }
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Convert videoIds to integers and filter out invalid ones
    const validVideoIds = videoIds
      .map(id => {
        const parsed = parseInt(id);
        return isNaN(parsed) ? null : parsed;
      })
      .filter(id => id !== null);
    
    if (validVideoIds.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least 3 valid video IDs'
      });
    }
    
    console.log(`[Trend Submit] Looking for ${validVideoIds.length} videos with IDs:`, validVideoIds);
    console.log(`[Trend Submit] User ID:`, userId);
    
    // Get videos from library
    const videoResult = await pool.query(
      'SELECT * FROM t_trend_spotter_library WHERE id = ANY($1) AND user_id = $2',
      [validVideoIds, userId]
    );
    
    console.log(`[Trend Submit] Found ${videoResult.rows.length} videos in database`);
    
    if (videoResult.rows.length < 3) {
      // Check if videos exist but belong to different user
      const allVideosResult = await pool.query(
        'SELECT id, user_id FROM t_trend_spotter_library WHERE id = ANY($1)',
        [validVideoIds]
      );
      
      console.log(`[Trend Submit] Total videos found (any user): ${allVideosResult.rows.length}`);
      console.log(`[Trend Submit] Video ownership:`, allVideosResult.rows.map(v => ({ id: v.id, user_id: v.user_id })));
      
      return res.status(400).json({
        success: false,
        error: `Not enough valid videos found. Found ${videoResult.rows.length} videos belonging to you out of ${validVideoIds.length} requested.`,
        found: videoResult.rows.length,
        requested: validVideoIds.length
      });
    }
    
    // Filter out videos without source_url
    const videosWithUrls = videoResult.rows.filter(v => v.source_url);
    
    if (videosWithUrls.length < 3) {
      return res.status(400).json({
        success: false,
        error: `Not enough videos with valid URLs. Found ${videosWithUrls.length} videos with URLs out of ${videoResult.rows.length} total.`,
        found: videosWithUrls.length,
        total: videoResult.rows.length
      });
    }
    
    // Extract URLs from library videos
    const urls = videosWithUrls.map(v => v.source_url);
    
    // Generate job ID
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    
    // Store job status
    jobStore.set(jobId, {
      id: jobId,
      status: 'running',
      urls: urls,
      videoCount: urls.length,
      progress: 0,
      createdAt: new Date(),
      userId: userId,
      type: 'trend_submit'
    });
    
    // Store trend name in job for later use
    if (trendName && trendName.trim()) {
      const job = jobStore.get(jobId);
      if (job) {
        job.trendName = trendName.trim();
        jobStore.set(jobId, job);
      }
    }
    
    // Process URLs and create trend (status will be 'pending')
    // Note: Slack notification is sent automatically in saveTrendTemplate function
    processTrendSpotterUrls(urls, userId, false, videoResult.rows, trendName?.trim() || undefined)
      .then(result => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'completed';
          job.templateId = result.templateId;
          job.completedAt = new Date();
          job.progress = 100;
          jobStore.set(jobId, job);
        }
      })
      .catch(error => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'failed';
          job.error = error.message;
          job.completedAt = new Date();
          jobStore.set(jobId, job);
        }
      });
    
    res.json({
      success: true,
      jobId: jobId,
      message: 'Trend submission started',
      videoCount: urls.length,
      estimatedTime: 20 // 20 seconds timer for trend generation
    });
  } catch (error) {
    console.error('Error submitting trend:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to submit trend'
    });
  }
});

/**
 * POST /api/trend-spotter/approve/:id
 * Approve a pending trend (admin only)
 */
router.post('/approve/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = await isAdminUser(req);
    
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Only admins can approve trends'
      });
    }
    
    // Check if trend exists
    const trendCheck = await pool.query(
      'SELECT id, status FROM t_trend_spotter_templates WHERE id = $1',
      [id]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    await pool.query(
      'UPDATE t_trend_spotter_templates SET status = $1 WHERE id = $2',
      ['approved', id]
    );

    // Send Slack notification only when trend is approved
    try {
      const trendRow = await pool.query(
        'SELECT id, trend_name, user_id, hook, template, why_it_works, trend_type, source_urls, optimization_cues FROM t_trend_spotter_templates WHERE id = $1',
        [id]
      );
      const trend = trendRow.rows[0];
      if (trend) {
        let userName = null;
        try {
          const userResult = await pool.query('SELECT email FROM t_users WHERE user_id = $1', [trend.user_id]);
          if (userResult.rows.length > 0) userName = userResult.rows[0].email;
        } catch (e) { /* ignore */ }
        const hookObj = typeof trend.hook === 'string' ? (() => { try { return JSON.parse(trend.hook); } catch { return null; } })() : trend.hook;
        const templateObj = typeof trend.template === 'string' ? (() => { try { return JSON.parse(trend.template); } catch { return null; } })() : trend.template;
        const sourceUrls = Array.isArray(trend.source_urls) ? trend.source_urls : (typeof trend.source_urls === 'string' ? (() => { try { return JSON.parse(trend.source_urls); } catch { return []; } })() : []) || [];
        const optimizationCues = typeof trend.optimization_cues === 'string' ? (() => { try { return JSON.parse(trend.optimization_cues); } catch { return {}; } })() : (trend.optimization_cues || {});
        const keyHashtags = Array.isArray(optimizationCues.keyHashtags) ? optimizationCues.keyHashtags : [];
        await slackService.notifyNewTrend({
          trendName: trend.trend_name,
          trendId: trend.id,
          userId: trend.user_id,
          status: 'approved',
          trendType: trend.trend_type || 'format',
          userName: userName,
          description: trend.why_it_works || null,
          whyItWorks: trend.why_it_works || null,
          hook: hookObj,
          template: templateObj,
          videoUrls: sourceUrls,
          keyHashtags
        });
      }
    } catch (slackError) {
      console.error('Error sending Slack notification on approve:', slackError);
    }

    res.json({
      success: true,
      message: 'Trend approved'
    });
  } catch (error) {
    console.error('Error approving trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to approve trend'
    });
  }
});

/**
 * POST /api/trend-spotter/reject/:id
 * Reject a pending trend
 */
router.post('/reject/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    await pool.query(
      'UPDATE t_trend_spotter_templates SET status = $1 WHERE id = $2',
      ['rejected', id]
    );
    
    res.json({
      success: true,
      message: 'Trend rejected'
    });
  } catch (error) {
    console.error('Error rejecting trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reject trend'
    });
  }
});

/**
 * POST /api/trend-spotter/process
 * Process a list of URLs: Apify download, Gemini analysis, and save to library
 * Used by Chrome extension
 */
router.post('/process', async (req, res) => {
  try {
    const { urls, userId } = req.body;
    
    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least one URL'
      });
    }
    
    // Validate URLs first
    const validUrls = urls.filter(url => {
      const trimmed = url.trim();
      return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
    });
    
    if (validUrls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide valid TikTok or Instagram URLs'
      });
    }
    
    // Use hardcoded account ID for Chrome extension requests if no userId provided
    const finalUserId = userId || 'act_1000000000000001';
    
    // Check if user has exceeded limits (skip for admin and hardcoded account)
    if (finalUserId !== 'act_1000000000000001') {
      const isAdmin = await isAdminUser(req);
      if (!isAdmin) {
        const limits = await checkUserLimits(finalUserId);
        console.log(`🔍 Chrome extension - Limits check result:`, limits);
        
        // Check for video limit exceeded - block if exceeded (same as manual upload)
        if (limits.exceeded && (limits.reason === 'video_limit' || limits.videoLimitExceeded)) {
          console.log(`🚫 Video limit exceeded for user ${finalUserId} (${limits.videoCount}/30). Blocking video addition.`);
          return res.status(403).json({
            success: false,
            error: 'video_limit_exceeded',
            message: `You have reached the free tier limit of ${limits.videoCount}/30 videos. Please upgrade to continue adding videos.`,
            videoCount: limits.videoCount,
            limit: 30,
            requiresPayment: true,
            limits: limits // Include full limits object for frontend
          });
        }
      }
    }
    
    // Generate job ID
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    
    // Store job status - use finalUserId to ensure consistent tracking
    jobStore.set(jobId, {
      id: jobId,
      status: 'running',
      urls: validUrls,
      videoCount: validUrls.length,
      progress: 0,
      createdAt: new Date(),
      userId: finalUserId, // Use finalUserId instead of userId || null for consistent tracking
      type: 'library_add'
    });
    
    console.log(`📊 Trend Spotter: Processing ${validUrls.length} URLs (Job: ${jobId})`);
    console.log(`📝 Job ${jobId} stored with userId: ${finalUserId}`);
    console.log(`📝 Request userId: ${userId}, finalUserId: ${finalUserId}`);
    
    // Return immediately with job ID
    const estimatedTimeSeconds = validUrls.length * 90; // 1.5 minutes (90 seconds) per video
    res.json({
      success: true,
      jobId: jobId,
      message: 'Adding videos to library',
      videoCount: validUrls.length,
      estimatedTime: estimatedTimeSeconds // 1.5 minutes per video
    });
    
    // Process URLs in background (don't await)
    // Pass true for addToLibrary to save videos instead of generating trend
    console.log(`📊 Trend Spotter: Starting job ${jobId} with ${validUrls.length} URLs for user ${finalUserId}`);
    console.log(`   URLs: ${validUrls.map(u => u.substring(0, 50)).join(', ')}`);
    
    processTrendSpotterUrls(validUrls, finalUserId, true)
      .then(result => {
        // Update job status to completed
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'completed';
          job.libraryCount = result.libraryCount || 0;
          job.failedCount = result.failedCount || 0;
          if (result.libraryVideoIds && result.libraryVideoIds.length > 0) {
            job.libraryVideoIds = result.libraryVideoIds;
          }
          job.completedAt = new Date();
          job.progress = 100;
          jobStore.set(jobId, job);
        }
        console.log(`✅ Trend Spotter: Job ${jobId} completed. ${result.libraryCount || 0} videos saved to library${result.failedCount > 0 ? `, ${result.failedCount} failed` : ''}`);
      })
      .catch(error => {
        // Update job status to failed
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'failed';
          job.error = error.message;
          job.errorStack = error.stack;
          job.completedAt = new Date();
          jobStore.set(jobId, job);
        }
        console.error(`❌ Trend Spotter: Job ${jobId} failed:`, error.message);
        console.error(`   Error stack:`, error.stack);
      });
    
  } catch (error) {
    console.error('Error starting trend spotter job:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start processing'
    });
  }
});

/**
 * External API for Auto Trend Spotter
 * Optional auth: set AUTO_TREND_SPOTTER_API_KEY in env; send header x-api-key: <key> to authenticate without session.
 * Then provide userId in body (email or user id string).
 */

function isExternalApiAuthenticated(req) {
  const apiKey = req.headers['x-api-key'];
  const envKey = process.env.AUTO_TREND_SPOTTER_API_KEY;
  return !!envKey && !!apiKey && envKey === apiKey;
}

/**
 * POST /api/trend-spotter/external/videos
 * Batch add TikTok or Instagram videos to the library (swap file).
 * Same flow as UI: Apify metadata + Gemini analysis, then insert into t_trend_spotter_library.
 * Body: { urls: string[], userId: string }
 * Optional header: x-api-key (required if no session)
 * Large batches are split into multiple jobs (max BATCH_SIZE URLs per job). Poll each jobId in jobIds for status; combine each job's libraryVideoIds when all complete.
 * Returns: { success, jobId, jobIds, videoCount, batchCount, estimatedTimeSeconds } — jobId is the first job (backward compatible); jobIds is the full list when batch is split.
 */
const EXTERNAL_VIDEOS_BATCH_SIZE = parseInt(process.env.AUTO_TREND_SPOTTER_BATCH_SIZE, 10) || 10;
const EXTERNAL_VIDEOS_MAX_URLS = parseInt(process.env.AUTO_TREND_SPOTTER_MAX_URLS_PER_REQUEST, 10) || 100;

router.post('/external/videos', async (req, res) => {
  try {
    const { urls, userId } = req.body;

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least one URL (urls: string[])'
      });
    }

    const externalAuth = isExternalApiAuthenticated(req);
    const finalUserId = userId || (externalAuth ? null : undefined);

    if (!finalUserId && !externalAuth) {
      return res.status(401).json({
        success: false,
        error: 'Provide userId in body and either a valid session or x-api-key header (AUTO_TREND_SPOTTER_API_KEY)'
      });
    }

    const effectiveUserId = finalUserId || process.env.AUTO_TREND_SPOTTER_DEFAULT_USER_ID || 'act_1000000000000001';

    const validUrls = urls.filter(url => {
      const trimmed = String(url).trim();
      return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
    });

    if (validUrls.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please provide valid TikTok or Instagram URLs'
      });
    }

    if (validUrls.length > EXTERNAL_VIDEOS_MAX_URLS) {
      return res.status(400).json({
        success: false,
        error: `Maximum ${EXTERNAL_VIDEOS_MAX_URLS} URLs per request. Got ${validUrls.length}. Split into multiple requests or increase AUTO_TREND_SPOTTER_MAX_URLS_PER_REQUEST.`
      });
    }

    const isAdmin = externalAuth ? false : await isAdminUser(req);
    if (!isAdmin && !externalAuth) {
      const limits = await checkUserLimits(effectiveUserId);
      if (limits.exceeded && (limits.reason === 'video_limit' || limits.videoLimitExceeded)) {
        return res.status(403).json({
          success: false,
          error: 'video_limit_exceeded',
          message: `Video limit reached (${limits.videoCount}/30). Upgrade to add more.`,
          videoCount: limits.videoCount,
          limit: 30
        });
      }
    }

    // Split into batches of EXTERNAL_VIDEOS_BATCH_SIZE
    const batches = [];
    for (let i = 0; i < validUrls.length; i += EXTERNAL_VIDEOS_BATCH_SIZE) {
      batches.push(validUrls.slice(i, i + EXTERNAL_VIDEOS_BATCH_SIZE));
    }

    const jobIds = [];
    for (const batchUrls of batches) {
      const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      jobIds.push(jobId);
      jobStore.set(jobId, {
        id: jobId,
        status: 'running',
        urls: batchUrls,
        videoCount: batchUrls.length,
        progress: 0,
        createdAt: new Date(),
        userId: effectiveUserId,
        type: 'library_add'
      });

      processTrendSpotterUrls(batchUrls, effectiveUserId, true)
        .then(result => {
          const job = jobStore.get(jobId);
          if (job) {
            job.status = 'completed';
            job.libraryCount = result.libraryCount || 0;
            job.failedCount = result.failedCount || 0;
            if (result.libraryVideoIds && result.libraryVideoIds.length > 0) {
              job.libraryVideoIds = result.libraryVideoIds;
            }
            job.completedAt = new Date();
            job.progress = 100;
            jobStore.set(jobId, job);
          }
        })
        .catch(error => {
          const job = jobStore.get(jobId);
          if (job) {
            job.status = 'failed';
            job.error = error.message;
            job.completedAt = new Date();
            jobStore.set(jobId, job);
          }
        });
    }

    const estimatedTimeSeconds = validUrls.length * 90;
    res.status(200).json({
      success: true,
      jobId: jobIds[0],
      jobIds,
      videoCount: validUrls.length,
      batchCount: batches.length,
      estimatedTimeSeconds,
      message: batches.length > 1
        ? `Batch add: ${validUrls.length} videos in ${batches.length} jobs. Poll each GET /api/trend-spotter/jobs/:jobId; combine job.libraryVideoIds from all when done.`
        : 'Videos are being added to the library. Poll GET /api/trend-spotter/jobs/:jobId for status.'
    });
  } catch (error) {
    console.error('External API (videos):', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start adding videos'
    });
  }
});

/**
 * POST /api/trend-spotter/external/videos-and-trend
 * Combo: batch add videos to library, then create a trend from those newly added videos. One job, one poll.
 * Body: { urls: string[], trendName: string, userId: string }
 * Requires at least 3 URLs. Same batching as /external/videos (default 10 URLs per batch). When all videos are added, creates a trend from the new library video IDs and sets job.templateId.
 * Returns: { success, jobId, videoCount, trendName, estimatedTimeSeconds } — poll GET /api/trend-spotter/jobs/:jobId; when completed, job.libraryVideoIds and job.templateId are set.
 */
router.post('/external/videos-and-trend', async (req, res) => {
  try {
    const { urls, trendName, userId } = req.body;

    if (!urls || !Array.isArray(urls) || urls.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least 3 URLs (urls: string[]) to add and then create a trend'
      });
    }

    if (!trendName || typeof trendName !== 'string' || !trendName.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a trend name (trendName: string)'
      });
    }

    const externalAuth = isExternalApiAuthenticated(req);
    const finalUserId = userId || (externalAuth ? null : undefined);

    if (!finalUserId && !externalAuth) {
      return res.status(401).json({
        success: false,
        error: 'Provide userId in body and either a valid session or x-api-key header (AUTO_TREND_SPOTTER_API_KEY)'
      });
    }

    const effectiveUserId = finalUserId || process.env.AUTO_TREND_SPOTTER_DEFAULT_USER_ID || 'act_1000000000000001';

    const validUrls = urls.filter(url => {
      const trimmed = String(url).trim();
      return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
    });

    if (validUrls.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'At least 3 valid TikTok or Instagram URLs required'
      });
    }

    if (validUrls.length > EXTERNAL_VIDEOS_MAX_URLS) {
      return res.status(400).json({
        success: false,
        error: `Maximum ${EXTERNAL_VIDEOS_MAX_URLS} URLs per request. Got ${validUrls.length}.`
      });
    }

    const isAdmin = externalAuth ? false : await isAdminUser(req);
    if (!isAdmin && !externalAuth) {
      const limits = await checkUserLimits(effectiveUserId);
      if (limits.exceeded && (limits.reason === 'video_limit' || limits.videoLimitExceeded)) {
        return res.status(403).json({
          success: false,
          error: 'video_limit_exceeded',
          message: `Video limit reached (${limits.videoCount}/30). Upgrade to add more.`,
          videoCount: limits.videoCount,
          limit: 30
        });
      }
    }

    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    jobStore.set(jobId, {
      id: jobId,
      status: 'running',
      type: 'videos_and_trend',
      urls: validUrls,
      videoCount: validUrls.length,
      trendName: trendName.trim(),
      userId: effectiveUserId,
      progress: 0,
      createdAt: new Date(),
      phase: 'adding_videos'
    });

    (async () => {
      try {
        const batches = [];
        for (let i = 0; i < validUrls.length; i += EXTERNAL_VIDEOS_BATCH_SIZE) {
          batches.push(validUrls.slice(i, i + EXTERNAL_VIDEOS_BATCH_SIZE));
        }
        const allLibraryVideoIds = [];
        for (const batchUrls of batches) {
          const result = await processTrendSpotterUrls(batchUrls, effectiveUserId, true);
          if (result.libraryVideoIds && result.libraryVideoIds.length > 0) {
            allLibraryVideoIds.push(...result.libraryVideoIds);
          }
        }

        const job = jobStore.get(jobId);
        if (job) {
          job.libraryVideoIds = allLibraryVideoIds;
          job.phase = 'creating_trend';
          jobStore.set(jobId, job);
        }

        if (allLibraryVideoIds.length < 3) {
          throw new Error(`Only ${allLibraryVideoIds.length} videos were added; need at least 3 to create a trend.`);
        }

        const videoResult = await pool.query(
          'SELECT * FROM t_trend_spotter_library WHERE id = ANY($1) AND user_id = $2',
          [allLibraryVideoIds, effectiveUserId]
        );
        const videosWithUrls = videoResult.rows.filter(v => v.source_url);
        if (videosWithUrls.length < 3) {
          throw new Error(`Not enough library videos with source_url to create trend (${videosWithUrls.length}).`);
        }

        const sourceUrls = videosWithUrls.map(v => v.source_url);
        const trimmedName = trendName.trim();
        const existingByName = await findExistingTrendByName(effectiveUserId, trimmedName);
        const existingByVideos = await findExistingTrendByVideoIds(effectiveUserId, allLibraryVideoIds);
        const existingId = existingByName?.id ?? existingByVideos?.id;
        if (existingId) {
          const completedJob = jobStore.get(jobId);
          if (completedJob) {
            completedJob.status = 'completed';
            completedJob.templateId = existingId;
            completedJob.libraryVideoIds = allLibraryVideoIds;
            completedJob.phase = 'completed';
            completedJob.completedAt = new Date();
            completedJob.progress = 100;
            completedJob.duplicateSkipped = true;
            completedJob.duplicateReason = existingByName ? 'same_trend_name' : 'same_video_set';
            jobStore.set(jobId, completedJob);
          }
        } else {
          const trendResult = await processTrendSpotterUrls(sourceUrls, effectiveUserId, false, videosWithUrls, trimmedName);

          const completedJob = jobStore.get(jobId);
          if (completedJob) {
            completedJob.status = 'completed';
            completedJob.templateId = trendResult.templateId;
            completedJob.libraryVideoIds = allLibraryVideoIds;
            completedJob.phase = 'completed';
            completedJob.completedAt = new Date();
            completedJob.progress = 100;
            jobStore.set(jobId, completedJob);
          }
        }
      } catch (err) {
        const failedJob = jobStore.get(jobId);
        if (failedJob) {
          failedJob.status = 'failed';
          failedJob.error = err.message;
          failedJob.phase = 'failed';
          failedJob.completedAt = new Date();
          jobStore.set(jobId, failedJob);
        }
      }
    })();

    const estimatedTimeSeconds = validUrls.length * 90 + 60;
    res.status(200).json({
      success: true,
      jobId,
      videoCount: validUrls.length,
      trendName: trendName.trim(),
      estimatedTimeSeconds,
      message: 'Batch add + trend creation started. Poll GET /api/trend-spotter/jobs/:jobId for status. When completed, job.templateId and job.libraryVideoIds are set.'
    });
  } catch (error) {
    console.error('External API (videos-and-trend):', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start videos-and-trend job'
    });
  }
});

/**
 * POST /api/trend-spotter/external/trends
 * Create a trend from a set of library video IDs and a trend name.
 * Same flow as UI: uses existing library rows (with Apify + Gemini data), runs Claude trend extraction, saves template.
 * Body: { videoIds: number[], trendName: string, userId: string }
 * Optional header: x-api-key (required if no session)
 * Returns: { success, jobId, videoCount, trendName, estimatedTimeSeconds } — poll GET /api/trend-spotter/jobs/:jobId for status.
 */
router.post('/external/trends', async (req, res) => {
  try {
    const { videoIds, trendName, userId } = req.body;

    if (!videoIds || !Array.isArray(videoIds) || videoIds.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least 3 video IDs (videoIds: number[])'
      });
    }

    if (!trendName || typeof trendName !== 'string' || !trendName.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a trend name (trendName: string)'
      });
    }

    const externalAuth = isExternalApiAuthenticated(req);
    const finalUserId = userId || (externalAuth ? null : undefined);

    if (!finalUserId && !externalAuth) {
      return res.status(401).json({
        success: false,
        error: 'Provide userId in body and either a valid session or x-api-key header (AUTO_TREND_SPOTTER_API_KEY)'
      });
    }

    const effectiveUserId = finalUserId || process.env.AUTO_TREND_SPOTTER_DEFAULT_USER_ID || 'act_1000000000000001';

    const validVideoIds = videoIds
      .map(id => (typeof id === 'number' ? id : parseInt(id, 10)))
      .filter(id => !isNaN(id));

    if (validVideoIds.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'At least 3 valid numeric video IDs required'
      });
    }

    const videoResult = await pool.query(
      'SELECT * FROM t_trend_spotter_library WHERE id = ANY($1) AND user_id = $2',
      [validVideoIds, effectiveUserId]
    );

    if (videoResult.rows.length < 3) {
      return res.status(400).json({
        success: false,
        error: `Not enough videos found for this user. Found ${videoResult.rows.length} of ${validVideoIds.length} requested.`,
        found: videoResult.rows.length,
        requested: validVideoIds.length
      });
    }

    const videosWithUrls = videoResult.rows.filter(v => v.source_url);
    if (videosWithUrls.length < 3) {
      return res.status(400).json({
        success: false,
        error: `Not enough videos with source URLs. Found ${videosWithUrls.length} of ${videoResult.rows.length}.`,
        found: videosWithUrls.length,
        total: videoResult.rows.length
      });
    }

    const trimmedName = trendName.trim();
    const existingByName = await findExistingTrendByName(effectiveUserId, trimmedName);
    if (existingByName) {
      return res.status(200).json({
        success: true,
        existingTemplateId: existingByName.id,
        message: 'Trend with this name already exists; no duplicate created.',
        jobId: null
      });
    }
    const existingByVideos = await findExistingTrendByVideoIds(effectiveUserId, validVideoIds);
    if (existingByVideos) {
      return res.status(200).json({
        success: true,
        existingTemplateId: existingByVideos.id,
        message: 'A trend with the same set of videos already exists; no duplicate created.',
        jobId: null
      });
    }

    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    jobStore.set(jobId, {
      id: jobId,
      status: 'running',
      urls: videosWithUrls.map(v => v.source_url),
      videoCount: videosWithUrls.length,
      progress: 0,
      createdAt: new Date(),
      userId: effectiveUserId,
      type: 'trend_submit',
      trendName: trimmedName
    });

    processTrendSpotterUrls(
      videosWithUrls.map(v => v.source_url),
      effectiveUserId,
      false,
      videoResult.rows,
      trimmedName
    )
      .then(result => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'completed';
          job.templateId = result.templateId;
          job.completedAt = new Date();
          job.progress = 100;
          jobStore.set(jobId, job);
        }
      })
      .catch(error => {
        const job = jobStore.get(jobId);
        if (job) {
          job.status = 'failed';
          job.error = error.message;
          job.completedAt = new Date();
          jobStore.set(jobId, job);
        }
      });

    res.status(200).json({
      success: true,
      jobId,
      videoCount: videosWithUrls.length,
      trendName: trendName.trim(),
      estimatedTimeSeconds: 20,
      message: 'Trend creation started. Poll GET /api/trend-spotter/jobs/:jobId for status.'
    });
  } catch (error) {
    console.error('External API (trends):', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to start trend creation'
    });
  }
});

/**
 * GET /api/trend-spotter/templates
 * Get trend templates. When userId is provided (including admin "view as"), return approved + that user's pending/draft only.
 * Anneliese/hello see approved + their own; admin viewing as X sees approved + X's.
 */
router.get('/templates', async (req, res) => {
  try {
    const { status, userId } = req.query;
    const isAdmin = await isAdminUser(req);
    const filterByUser = !!userId;
    
    let query = `
      SELECT 
        t.id, t.user_id, t.trend_name, t.trend_summary, t.trend_elements, t.how_to_use,
        t.source_urls, t.video_count, t.status, t.created_at,
        t.hook, t.trend_type, t.trend_anchor, t.template, t.optimization_cues,
        t.why_it_works, t.difficulty_to_create,
        u.name as submitter_name,
        u.email as submitter_email,
        COUNT(DISTINCT vt.video_id) as saved_count,
        COALESCE(SUM(
          COALESCE(
            (l.apify_metadata->>'playCount')::bigint,
            (l.apify_metadata->>'videoPlayCount')::bigint,
            (l.apify_metadata->>'videoViewCount')::bigint,
            (l.apify_metadata->>'viewCount')::bigint,
            (l.apify_metadata->>'views')::bigint,
            (l.apify_metadata->>'view_count')::bigint,
            (l.apify_metadata->>'views_count')::bigint,
            (l.apify_metadata->>'video_view_count')::bigint,
            l.apify_views,
            0
          )
        ), 0) as total_views
      FROM t_trend_spotter_templates t
      LEFT JOIN users u ON LOWER(u.email) = LOWER(t.user_id)
      LEFT JOIN t_video_trends vt ON t.id = vt.trend_id
      LEFT JOIN t_trend_spotter_library l ON vt.video_id = l.id
    `;
    
    const params = [];
    let paramIndex = 1;
    
    if (filterByUser) {
      // Scoped to user: approved + this user's pending/draft only (same as non-admin)
      if (status) {
        query += ` WHERE t.status = $${paramIndex}`;
        params.push(status);
        paramIndex++;
        if ((status === 'pending' || status === 'draft') && userId) {
          query += ` AND t.user_id = $${paramIndex}`;
          params.push(userId);
          paramIndex++;
        }
      } else {
        query += ` WHERE t.status = 'approved' OR (t.status IN ('pending', 'draft') AND t.user_id = $${paramIndex})`;
        params.push(userId || '');
        paramIndex++;
      }
    } else if (isAdmin) {
      // Admin, no userId: see all templates
      if (status) {
        query += ` WHERE t.status = $${paramIndex}`;
        params.push(status);
        paramIndex++;
      }
    } else {
      // Non-admin, no userId (shouldn't happen if frontend always sends userId)
      query += ` WHERE t.status = 'approved' OR (t.status IN ('pending', 'draft') AND t.user_id = $${paramIndex})`;
      params.push(userId || '');
      paramIndex++;
    }
    
    query += ` GROUP BY t.id, t.user_id, t.trend_name, t.trend_summary, t.trend_elements, t.how_to_use,
        t.source_urls, t.video_count, t.status, t.created_at,
        t.hook, t.trend_type, t.trend_anchor, t.template, t.optimization_cues,
        t.why_it_works, t.difficulty_to_create, u.name, u.email
      ORDER BY t.created_at DESC`;
    
    const result = await pool.query(query, params);
    
    // Transform results to include savedCount and totalViews
    const templates = result.rows.map(row => ({
      ...row,
      savedCount: parseInt(row.saved_count) || 0,
      totalViews: parseInt(row.total_views) || 0
    }));
    
    res.json({
      success: true,
      templates,
      total: templates.length
    });
  } catch (error) {
    console.error('Error fetching trend templates:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch trend templates'
    });
  }
});

/**
 * POST /api/trend-spotter/templates/create-draft
 * Create a draft trend with just a name (for quick creation from dropdown)
 */
router.post('/templates/create-draft', async (req, res) => {
  try {
    const { trendName, userId } = req.body;
    
    if (!trendName || !trendName.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Trend name is required'
      });
    }
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Create a draft trend with new structure (matching prototype)
    const result = await pool.query(`
      INSERT INTO t_trend_spotter_templates (
        user_id, trend_name, trend_summary, trend_elements, how_to_use, status, video_count,
        hook, trend_type, trend_anchor, template, optimization_cues,
        why_it_works, difficulty_to_create,
        created_at
      ) VALUES ($1, $2, NULL, NULL, NULL, 'draft', 0, $3, $4, $5, $6, $7, $8, $9, NOW())
      RETURNING id, trend_name, status, hook, trend_type, template, why_it_works, difficulty_to_create
    `, [
      userId, 
      trendName.trim(),
      JSON.stringify({ visual: '', text_overlay: '', sound: '' }), // hook
      'format', // trend_type
      JSON.stringify({ type: 'format' }), // trend_anchor
      JSON.stringify({ visual: '', text_overlay: '', sound: '' }), // template
      JSON.stringify({ suggestedCaptions: [], keyHashtags: [] }), // optimization_cues
      '', // why_it_works
      JSON.stringify({ score: 2, requirements: [] }) // difficulty_to_create
    ]);
    
    const trend = result.rows[0];
    
    // Slack notification is sent only when trend is approved (see approve endpoint)

    res.json({
      success: true,
      trend: trend
    });
  } catch (error) {
    console.error('Error creating draft trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create draft trend'
    });
  }
});

/**
 * GET /api/trend-spotter/share/:id
 * Public read-only trend detail (no auth). Only approved trends are shareable.
 */
router.get('/share/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const templateResult = await pool.query(
      'SELECT * FROM t_trend_spotter_templates WHERE id = $1 AND status = $2',
      [id, 'approved']
    );

    if (templateResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found or not shareable. Only approved trends can be shared.'
      });
    }

    const template = templateResult.rows[0];

    const topVideosResult = await pool.query(`
      SELECT 
        l.*,
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'videoViewCount')::bigint,
          (l.apify_metadata->>'viewCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          (l.apify_metadata->>'views_count')::bigint,
          (l.apify_metadata->>'video_view_count')::bigint,
          l.apify_views,
          0
        ) as views,
        COALESCE(
          (l.apify_metadata->>'diggCount')::bigint,
          (l.apify_metadata->>'likeCount')::bigint,
          (l.apify_metadata->>'likesCount')::bigint,
          (l.apify_metadata->>'likes')::bigint,
          (l.apify_metadata->>'like_count')::bigint,
          (l.apify_metadata->>'likes_count')::bigint,
          l.apify_likes,
          0
        ) as likes,
        COALESCE(
          (l.apify_metadata->>'commentCount')::bigint,
          (l.apify_metadata->>'commentsCount')::bigint,
          (l.apify_metadata->>'comments')::bigint,
          (l.apify_metadata->>'comment_count')::bigint,
          (l.apify_metadata->>'comments_count')::bigint,
          l.apify_comments,
          0
        ) as comments
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      WHERE vt.trend_id = $1
        AND l.video_url IS NOT NULL
        AND l.video_url != ''
      ORDER BY (
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'videoViewCount')::bigint,
          (l.apify_metadata->>'viewCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          (l.apify_metadata->>'views_count')::bigint,
          (l.apify_metadata->>'video_view_count')::bigint,
          l.apify_views,
          0
        ) +
        COALESCE(
          (l.apify_metadata->>'diggCount')::bigint,
          (l.apify_metadata->>'likeCount')::bigint,
          (l.apify_metadata->>'likesCount')::bigint,
          (l.apify_metadata->>'likes')::bigint,
          (l.apify_metadata->>'like_count')::bigint,
          (l.apify_metadata->>'likes_count')::bigint,
          l.apify_likes,
          0
        ) +
        COALESCE(
          (l.apify_metadata->>'commentCount')::bigint,
          (l.apify_metadata->>'commentsCount')::bigint,
          (l.apify_metadata->>'comments')::bigint,
          (l.apify_metadata->>'comment_count')::bigint,
          (l.apify_metadata->>'comments_count')::bigint,
          l.apify_comments,
          0
        )
      ) DESC
      LIMIT 3
    `, [id]);

    const topVideos = topVideosResult.rows.map((row) => {
      let coverUrl = null;
      if (row.apify_metadata) {
        const meta = typeof row.apify_metadata === 'string' ? JSON.parse(row.apify_metadata) : row.apify_metadata;
        coverUrl = meta.dynamicCover || meta.originCover || meta.cover || meta.coverUrl || meta.cover_url || (meta.coverUrls && meta.coverUrls[0]) || null;
      }
      return {
        ...row,
        cover_url: coverUrl,
        coverUrl
      };
    });

    res.json({
      success: true,
      template,
      topVideos
    });
  } catch (error) {
    console.error('Error fetching shared trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to load shared trend'
    });
  }
});

/**
 * GET /api/trend-spotter/templates/:id
 * Get a specific trend template with video analyses (shareable if approved)
 */
router.get('/templates/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    // Allow viewing any approved trend (shareable) or user's own trends
    const templateResult = await pool.query(
      isAdmin
        ? 'SELECT * FROM t_trend_spotter_templates WHERE id = $1'
        : 'SELECT * FROM t_trend_spotter_templates WHERE id = $1 AND (status = \'approved\' OR user_id = $2)',
      isAdmin ? [id] : [id, userId]
    );
    
    if (templateResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Template not found or not accessible. Only approved trends are shareable.'
      });
    }
    
    // Get video analyses
    const videosResult = await pool.query(
      'SELECT * FROM t_trend_spotter_videos WHERE template_id = $1 ORDER BY created_at',
      [id]
    );
    
    res.json({
      success: true,
      template: templateResult.rows[0],
      videos: videosResult.rows
    });
  } catch (error) {
    console.error('Error fetching trend template:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch trend template'
    });
  }
});

/**
 * PUT /api/trend-spotter/templates/:id
 * Update a trend template (hook, template, why_it_works, difficulty, hashtags, etc.)
 */
router.put('/templates/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      hook, 
      trend_type, 
      trend_anchor, 
      template, 
      optimization_cues, 
      why_it_works, 
      difficulty_to_create,
      trend_name,
      trend_summary,
      trend_elements,
      how_to_use
    } = req.body;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Verify template exists
    const checkResult = await pool.query(
      'SELECT user_id FROM t_trend_spotter_templates WHERE id = $1',
      [id]
    );
    
    if (checkResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    // Admin can update any template, regular users can only update their own
    if (!isAdmin && checkResult.rows[0].user_id !== userId) {
      return res.status(403).json({
        success: false,
        error: 'You can only edit your own trends'
      });
    }
    
    // Build update query dynamically
    const updates = [];
    const values = [];
    let paramIndex = 1;
    
    if (hook !== undefined) {
      updates.push(`hook = $${paramIndex}`);
      values.push(typeof hook === 'object' ? JSON.stringify(hook) : hook);
      paramIndex++;
    }
    if (trend_type !== undefined) {
      updates.push(`trend_type = $${paramIndex}`);
      values.push(trend_type);
      paramIndex++;
    }
    if (trend_anchor !== undefined) {
      updates.push(`trend_anchor = $${paramIndex}`);
      values.push(typeof trend_anchor === 'object' ? JSON.stringify(trend_anchor) : trend_anchor);
      paramIndex++;
    }
    if (template !== undefined) {
      updates.push(`template = $${paramIndex}`);
      values.push(typeof template === 'object' ? JSON.stringify(template) : template);
      paramIndex++;
    }
    if (optimization_cues !== undefined) {
      updates.push(`optimization_cues = $${paramIndex}`);
      values.push(typeof optimization_cues === 'object' ? JSON.stringify(optimization_cues) : optimization_cues);
      paramIndex++;
    }
    if (why_it_works !== undefined) {
      updates.push(`why_it_works = $${paramIndex}`);
      values.push(why_it_works);
      paramIndex++;
    }
    if (difficulty_to_create !== undefined) {
      updates.push(`difficulty_to_create = $${paramIndex}`);
      values.push(typeof difficulty_to_create === 'object' ? JSON.stringify(difficulty_to_create) : difficulty_to_create);
      paramIndex++;
    }
    if (trend_name !== undefined) {
      updates.push(`trend_name = $${paramIndex}`);
      values.push(trend_name);
      paramIndex++;
    }
    if (trend_summary !== undefined) {
      updates.push(`trend_summary = $${paramIndex}`);
      values.push(trend_summary);
      paramIndex++;
    }
    if (trend_elements !== undefined) {
      updates.push(`trend_elements = $${paramIndex}`);
      values.push(Array.isArray(trend_elements) ? JSON.stringify(trend_elements) : trend_elements);
      paramIndex++;
    }
    if (how_to_use !== undefined) {
      updates.push(`how_to_use = $${paramIndex}`);
      values.push(how_to_use);
      paramIndex++;
    }
    
    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No fields to update'
      });
    }
    
    updates.push(`updated_at = NOW()`);
    values.push(id);
    
    const query = `
      UPDATE t_trend_spotter_templates 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;
    
    const result = await pool.query(query, values);
    
    res.json({
      success: true,
      template: result.rows[0]
    });
  } catch (error) {
    console.error('Error updating trend template:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update trend template'
    });
  }
});

/**
 * GET /api/trend-spotter/jobs/:jobId
 * Get status of a specific job
 */
router.get('/jobs/:jobId', (req, res) => {
  try {
    const { jobId } = req.params;
    const job = jobStore.get(jobId);
    
    if (!job) {
      return res.status(404).json({
        success: false,
        error: 'Job not found'
      });
    }
    
    res.json({
      success: true,
      job: job
    });
  } catch (error) {
    console.error('Error fetching job status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch job status'
    });
  }
});

/**
 * GET /api/trend-spotter/jobs
 * Get all active/running jobs (optionally filtered by userId)
 */
router.get('/jobs', (req, res) => {
  try {
    const { userId } = req.query;
    let activeJobs = Array.from(jobStore.values())
      .filter(job => job.status === 'running' || job.status === 'completed' || job.status === 'failed');
    
    // Filter by userId if provided
    // Also include jobs with matching userId, 'anonymous', or null
    if (userId) {
      activeJobs = activeJobs.filter(job => 
        job.userId === userId || 
        job.userId === 'anonymous' || 
        job.userId === null ||
        !job.userId
      );
    }
    
    // Sort by creation date (newest first)
    activeJobs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    res.json({
      success: true,
      jobs: activeJobs
    });
  } catch (error) {
    console.error('Error fetching active jobs:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch active jobs'
    });
  }
});

/**
 * GET /api/trend-spotter/queue/status
 * Get Apify queue status
 */
router.get('/queue/status', (req, res) => {
  try {
    const status = apifyQueue.getStatus();
    res.json({
      success: true,
      queue: status
    });
  } catch (error) {
    console.error('Error fetching queue status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch queue status'
    });
  }
});

/**
 * DELETE /api/trend-spotter/library/:id
 * Delete a video from the library
 */
router.delete('/library/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Verify video belongs to user
    const videoCheck = await pool.query(
      'SELECT id FROM t_trend_spotter_library WHERE id = $1 AND user_id = $2',
      [id, userId]
    );
    
    if (videoCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Video not found or unauthorized'
      });
    }
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Get trend IDs that this video is linked to (for updating video_count)
      const trendIdsResult = await client.query(
        'SELECT DISTINCT trend_id FROM t_video_trends WHERE video_id = $1',
        [id]
      );
      const trendIds = trendIdsResult.rows.map(r => r.trend_id);
      
      // Delete video-trend relationships (CASCADE will handle this, but we do it explicitly for clarity)
      await client.query('DELETE FROM t_video_trends WHERE video_id = $1', [id]);
      
      // Delete the video
      await client.query('DELETE FROM t_trend_spotter_library WHERE id = $1', [id]);
      
      // Update video_count for affected trends
      for (const trendId of trendIds) {
        await client.query(`
          UPDATE t_trend_spotter_templates
          SET video_count = (
            SELECT COUNT(DISTINCT vt.video_id)
            FROM t_video_trends vt
            WHERE vt.trend_id = $1
          )
          WHERE id = $1
        `, [trendId]);
      }
      
      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Video deleted successfully'
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error deleting video:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete video'
    });
  }
});

/**
 * DELETE /api/trend-spotter/templates/:id
 * Delete a trend template (does not delete associated videos, just removes the trend)
 */
router.delete('/templates/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if trend exists
    const trendCheck = await pool.query(
      'SELECT id, user_id FROM t_trend_spotter_templates WHERE id = $1',
      [id]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    const trend = trendCheck.rows[0];
    
    // Verify trend belongs to user (unless admin)
    if (!isAdmin && trend.user_id !== userId) {
      return res.status(403).json({
        success: false,
        error: 'Only the trend owner or admin can delete this trend'
      });
    }
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Delete video-trend relationships
      await client.query('DELETE FROM t_video_trends WHERE trend_id = $1', [id]);
      
      // Delete the trend template
      await client.query('DELETE FROM t_trend_spotter_templates WHERE id = $1', [id]);
      
      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Trend deleted successfully'
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error deleting trend template:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete trend template'
    });
  }
});

/**
 * POST /api/trend-spotter/content-board/briefs
 * Create a new brief
 */
router.post('/content-board/briefs', async (req, res) => {
  try {
    const { userId, trendId, trend_id, angle, shots, caption, notes, status, sound_link, tags, video_ids, template: templateBody, creation_source: creationSourceRaw } = req.body;
    
    if (!userId || !angle) {
      return res.status(400).json({
        success: false,
        error: 'User ID and angle are required'
      });
    }
    
    // Check if creating an idea (status === 'ideas') and if user has exceeded limits
    const finalStatus = status || 'ideas';
    console.log('📝 Brief creation - status:', finalStatus, 'userId:', userId);
    
    // Check if user has exceeded limits (skip for admin)
    // Even if limit exceeded, we'll still create but mark as hidden
    let shouldHideIdea = false;
    if (finalStatus === 'ideas') {
      console.log('🔍 Checking limits for idea creation...');
      const isAdmin = await isAdminUser(req);
      console.log('   Is admin:', isAdmin);
      
      if (!isAdmin) {
        const limits = await checkUserLimits(userId);
        console.log('   Limits check result:', limits);
        
        // Check specifically for idea limit (even if video limit is also exceeded)
        // We need to check the ideaCount directly since checkUserLimits might return video_limit first
        if (limits.exceeded) {
          // If idea limit is exceeded, don't block - allow creation but mark as hidden
          if (limits.ideaCount >= 5 || limits.reason === 'idea_limit') {
            console.log('⚠️ Daily idea limit exceeded! Idea will be saved but hidden until payment. Daily idea count:', limits.ideaCount);
            shouldHideIdea = true;
          }
        }
        if (!shouldHideIdea) {
        console.log('✅ User within limits, allowing brief creation. Idea count:', limits.ideaCount);
        }
      } else {
        console.log('✅ Admin user, skipping limit check');
      }
    } else {
      console.log('📝 Creating brief with status:', finalStatus, '(not an idea, no limit check)');
    }
    
    // Accept both trendId and trend_id for compatibility
    const finalTrendId = trendId || trend_id || null;
    const parsedTrendId = finalTrendId ? parseInt(finalTrendId) : null;
    
    console.log('Creating brief with trend_id:', parsedTrendId, 'from trendId:', trendId, 'trend_id:', trend_id);
    console.log('Tags received:', tags, 'Type:', typeof tags, 'Is Array:', Array.isArray(tags));
    
    // Get max display_order for the status to append at the end
    const maxOrderResult = await pool.query(`
      SELECT COALESCE(MAX(display_order), -1) as max_order
      FROM t_content_board_briefs
      WHERE status = $1 AND (user_id = $2 OR id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $2))
    `, [finalStatus, userId]);
    const displayOrder = (maxOrderResult.rows[0].max_order || -1) + 1;
    
    // Process tags - ensure it's an array
    const tagsArray = Array.isArray(tags) ? tags.filter(t => t && t.trim()) : [];
    const allowedSources = ['trend_generate', 'video_generate', 'manual_board'];
    const creationSource = allowedSources.includes(creationSourceRaw) ? creationSourceRaw : 'manual_board';
    
    let result;
    try {
      result = await pool.query(`
      INSERT INTO t_content_board_briefs (user_id, trend_id, angle, shots, caption, notes, status, display_order, sound_link, tags, is_hidden, template, creation_source)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `, [userId, parsedTrendId, angle, shots || [], caption || '', notes || '', finalStatus, displayOrder, sound_link || null, tagsArray, shouldHideIdea, templateBody && typeof templateBody === 'object' ? JSON.stringify(templateBody) : null, creationSource]);
    } catch (insertErr) {
      if (insertErr.message && insertErr.message.includes('creation_source')) {
        result = await pool.query(`
      INSERT INTO t_content_board_briefs (user_id, trend_id, angle, shots, caption, notes, status, display_order, sound_link, tags, is_hidden, template)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `, [userId, parsedTrendId, angle, shots || [], caption || '', notes || '', finalStatus, displayOrder, sound_link || null, tagsArray, shouldHideIdea, templateBody && typeof templateBody === 'object' ? JSON.stringify(templateBody) : null]);
      } else {
        throw insertErr;
      }
    }
    
    console.log('Created brief with ID:', result.rows[0].id, 'trend_id:', result.rows[0].trend_id);
    console.log('Tags saved:', result.rows[0].tags);
    
    // Save video_ids to junction table if provided
    if (Array.isArray(video_ids) && video_ids.length > 0) {
      const videoIdValues = video_ids.filter(id => id && !isNaN(parseInt(id))).map(id => parseInt(id));
      if (videoIdValues.length > 0) {
        try {
          await pool.query(`
            INSERT INTO t_brief_videos (brief_id, video_id)
            SELECT $1, unnest($2::int[])
            ON CONFLICT (brief_id, video_id) DO NOTHING
          `, [result.rows[0].id, videoIdValues]);
          console.log(`Saved ${videoIdValues.length} video(s) to brief ${result.rows[0].id}`);
        } catch (videoError) {
          console.error('Error saving brief videos:', videoError);
          // Don't fail the request if video saving fails
        }
      }
    }
    
    // Ensure tags is always an array in the response
    const briefResponse = {
      ...result.rows[0],
      tags: Array.isArray(result.rows[0].tags) ? result.rows[0].tags : []
    };
    
    res.json({
      success: true,
      brief: briefResponse,
      message: shouldHideIdea 
        ? 'Idea saved successfully. It will appear after you upgrade.'
        : 'Idea saved successfully',
      willBeHidden: shouldHideIdea
    });
  } catch (error) {
    console.error('Error creating brief:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create brief'
    });
  }
});

/**
 * PUT /api/trend-spotter/content-board/briefs/:id
 * Update a brief (e.g., change status)
 */
router.put('/content-board/briefs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, status, targetBriefId, video_ids, ...updates } = req.body;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if user has permission and get current status
    const permissionCheck = await pool.query(`
      SELECT id, status FROM t_content_board_briefs
      WHERE id = $1 AND (user_id = $2 OR id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $2 AND permission = 'edit'))
    `, [id, userId]);
    
    if (permissionCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Brief not found or unauthorized'
      });
    }
    
    const currentStatus = permissionCheck.rows[0].status;
    
    // Handle reordering within same column
    if (status && targetBriefId && status === currentStatus) {
        // Same column reordering
        // Get all briefs in this status column, ordered by display_order
        const allBriefs = await pool.query(`
          SELECT id, display_order 
          FROM t_content_board_briefs
          WHERE status = $1 AND (user_id = $2 OR id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $2))
          ORDER BY display_order ASC, created_at ASC
        `, [status, userId]);
        
        // Find positions
        const draggedIndex = allBriefs.rows.findIndex(b => b.id === parseInt(id));
        const targetIndex = allBriefs.rows.findIndex(b => b.id === parseInt(targetBriefId));
        
        if (draggedIndex !== -1 && targetIndex !== -1 && draggedIndex !== targetIndex) {
          // Remove dragged brief from array
          const [draggedBrief] = allBriefs.rows.splice(draggedIndex, 1);
          // Insert at target position
          allBriefs.rows.splice(targetIndex, 0, draggedBrief);
          
          // Update all display_order values
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            for (let i = 0; i < allBriefs.rows.length; i++) {
              await client.query(`
                UPDATE t_content_board_briefs
                SET display_order = $1, updated_at = NOW()
                WHERE id = $2
              `, [i, allBriefs.rows[i].id]);
            }
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
        }
    }
    
    // Handle status change and other updates
    const setClauses = [];
    const queryParams = [id];
    let paramIndex = 2;
    
    if (status) {
      setClauses.push(`status = $${paramIndex}`);
      queryParams.push(status);
      paramIndex++;
    }
    
    if (Object.keys(updates).length > 0) {
      Object.keys(updates).forEach(key => {
        if (['angle', 'shots', 'caption', 'notes', 'trend_id', 'sound_link', 'tags', 'template'].includes(key)) {
          setClauses.push(`${key} = $${paramIndex}`);
          if (key === 'shots' || key === 'tags') {
            // PostgreSQL expects array format, node-postgres handles arrays directly
            const arrayValue = Array.isArray(updates[key]) ? updates[key] : [];
            // For tags, filter out empty strings
            queryParams.push(key === 'tags' ? arrayValue.filter(t => t && t.trim()) : arrayValue);
          } else if (key === 'template') {
            queryParams.push(updates[key] != null && typeof updates[key] === 'object' ? JSON.stringify(updates[key]) : null);
          } else {
            queryParams.push(updates[key]);
          }
          paramIndex++;
        }
      });
    }
    
    // If status changed, update display_order to be last in new column
    if (status && status !== currentStatus) {
      const maxOrderResult = await pool.query(`
        SELECT COALESCE(MAX(display_order), -1) as max_order
        FROM t_content_board_briefs
        WHERE status = $1 AND (user_id = $2 OR id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $2))
      `, [status, userId]);
      const newOrder = (maxOrderResult.rows[0].max_order || -1) + 1;
      setClauses.push(`display_order = $${paramIndex}`);
      queryParams.push(newOrder);
      paramIndex++;
    }
    
    // Handle video_ids update separately (junction table)
    if (video_ids !== undefined) {
      try {
        // Delete existing video associations
        await pool.query('DELETE FROM t_brief_videos WHERE brief_id = $1', [id]);
        
        // Insert new video associations if provided
        if (Array.isArray(video_ids) && video_ids.length > 0) {
          const videoIdValues = video_ids.filter(vid => vid && !isNaN(parseInt(vid))).map(vid => parseInt(vid));
          if (videoIdValues.length > 0) {
            await pool.query(`
              INSERT INTO t_brief_videos (brief_id, video_id)
              SELECT $1, unnest($2::int[])
              ON CONFLICT (brief_id, video_id) DO NOTHING
            `, [id, videoIdValues]);
          }
        }
      } catch (videoError) {
        console.error('Error updating brief videos:', videoError);
        // Don't fail the request if video update fails
      }
    }
    
    if (setClauses.length > 0) {
      setClauses.push('updated_at = NOW()');
      const query = `
        UPDATE t_content_board_briefs
        SET ${setClauses.join(', ')}
        WHERE id = $1
        RETURNING *
      `;
      
      const result = await pool.query(query, queryParams);
      
      res.json({
        success: true,
        brief: result.rows[0]
      });
    } else {
      // Just return the brief if no updates needed (reordering already handled)
      const result = await pool.query(`
        SELECT * FROM t_content_board_briefs WHERE id = $1
      `, [id]);
      
      res.json({
        success: true,
        brief: result.rows[0]
      });
    }
  } catch (error) {
    console.error('Error updating brief:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update brief'
    });
  }
});

/**
 * DELETE /api/trend-spotter/content-board/briefs/:id
 * Delete a brief
 */
router.delete('/content-board/briefs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    const result = await pool.query(
      isAdmin
        ? `DELETE FROM t_content_board_briefs WHERE id = $1 RETURNING id`
        : `DELETE FROM t_content_board_briefs WHERE id = $1 AND (user_id = $2 OR id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $2 AND permission = 'edit')) RETURNING id`,
      isAdmin ? [id] : [id, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Brief not found or unauthorized'
      });
    }
    
    res.json({
      success: true,
      message: 'Brief deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting brief:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete brief'
    });
  }
});

/**
 * GET /api/trend-spotter/content-board/briefs
 * Get briefs for a user. When userId is provided (including admin "view as"), return only that user's briefs + shared with them.
 * Anneliese/hello see only their own + shared; admin viewing as X sees only X's + shared with X.
 */
router.get('/content-board/briefs', async (req, res) => {
  try {
    const { userId, status, tags } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    const filterByUser = !!userId;
    
    let query = `
      SELECT b.*, 
        b.trend_id,
        (SELECT COALESCE(json_agg(json_build_object('id', c.id, 'user_id', c.user_id, 'permission', c.permission)), '[]'::json)
         FROM t_brief_collaborators c WHERE c.brief_id = b.id) as collaborators,
        (SELECT COALESCE(json_agg(json_build_object('id', cm.id, 'user_id', cm.user_id, 'user_name', cm.user_name, 'comment_text', cm.comment_text, 'created_at', cm.created_at) ORDER BY cm.created_at DESC), '[]'::json)
         FROM t_brief_comments cm WHERE cm.brief_id = b.id) as comments,
        (SELECT COALESCE(json_agg(bv.video_id), '[]'::json)
         FROM t_brief_videos bv WHERE bv.brief_id = b.id) as video_ids
      FROM t_content_board_briefs b
    `;
    
    const params = [];
    let paramIndex = 1;
    
    // Check if target user has paid (for hidden items) when scoped to a user
    let hasAccess = false;
    if (filterByUser && userId) {
      try {
        const userResult = await pool.query(
          'SELECT has_paid, next_billing_date FROM users WHERE email = $1 OR id::text = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          const { has_paid, next_billing_date } = userResult.rows[0];
          hasAccess = has_paid === true;
          if (!hasAccess && next_billing_date) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const billingDate = new Date(next_billing_date);
            billingDate.setHours(0, 0, 0, 0);
            hasAccess = today <= billingDate;
          }
        }
      } catch (err) {
        console.warn('Error checking user access for briefs filter:', err);
      }
    }
    
    if (filterByUser) {
      // Only this user's briefs + briefs shared with them
      query += ` WHERE (b.user_id = $${paramIndex} OR b.id IN (SELECT brief_id FROM t_brief_collaborators WHERE user_id = $${paramIndex}))`;
      if (!hasAccess) {
        query += ` AND (b.is_hidden = false OR b.is_hidden IS NULL)`;
      }
      params.push(userId);
      paramIndex++;
    } else {
      // Admin, no userId: see all briefs
      query += ` WHERE 1=1`;
    }
    
    if (status) {
      query += ` AND b.status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }
    
    // Filter by tags - if tags query param is provided, filter briefs that contain any of those tags
    if (tags) {
      const tagArray = Array.isArray(tags) ? tags : [tags];
      const tagPlaceholders = tagArray.map((_, i) => `$${paramIndex + i}`).join(',');
      query += ` AND b.tags && ARRAY[${tagPlaceholders}]::text[]`;
      params.push(...tagArray);
      paramIndex += tagArray.length;
    }
    
    query += ` ORDER BY b.display_order ASC, b.created_at ASC`;
    
    const result = await pool.query(query, params);
    
    // Process briefs to ensure video_ids is always an array
    const briefs = result.rows.map(brief => ({
      ...brief,
      video_ids: Array.isArray(brief.video_ids) ? brief.video_ids.filter(id => id !== null) : [],
      tags: Array.isArray(brief.tags) ? brief.tags : []
    }));
    
    res.json({
      success: true,
      briefs: briefs
    });
  } catch (error) {
    console.error('Error fetching briefs:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch briefs'
    });
  }
});

/**
 * GET /api/trend-spotter/trends/:id/videos
 * Get all videos assigned to a trend (for shared trends, shows all videos)
 */
router.get('/trends/:id/videos', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    // Check if trend is approved (shareable) or user owns it
    const trendCheck = await pool.query(
      'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = $1',
      [id]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    const trend = trendCheck.rows[0];
    const isTrendOwner = trend.user_id === userId || isAdmin;
    const isShareable = trend.status === 'approved';
    
    // Build query - show all videos for approved trends or if user owns the trend
    let query = `
      SELECT 
        l.*
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      WHERE vt.trend_id = $1
    `;
    
    const params = [id];
    // Only filter by user_id if trend is not approved and user is not owner/admin
    if (!isShareable && !isTrendOwner && !isAdmin) {
      query += ` AND l.user_id = $2`;
      params.push(userId);
    }
    
    query += ` ORDER BY l.created_at DESC`;
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      videos: result.rows
    });
  } catch (error) {
    console.error('Error fetching videos from trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch videos from trend'
    });
  }
});

/**
 * GET /api/trend-spotter/trends/:id/top-videos
 * Get top 3 performing videos from a trend
 */
router.get('/trends/:id/top-videos', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);
    
    if (!userId && !isAdmin) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if trend is approved (shareable) or user owns it
    const trendCheck = await pool.query(
      'SELECT id, status, user_id FROM t_trend_spotter_templates WHERE id = $1',
      [id]
    );
    
    if (trendCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found'
      });
    }
    
    const trend = trendCheck.rows[0];
    const isTrendOwner = trend.user_id === userId || isAdmin;
    const isShareable = trend.status === 'approved';
    
    // Get top 3 videos from the trend, ordered by performance (views + likes + comments + shares)
    // For approved trends, show all videos. For pending/draft, only show if user owns trend or owns videos
    let query = `
      SELECT 
        l.*,
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'videoViewCount')::bigint,
          (l.apify_metadata->>'viewCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          (l.apify_metadata->>'views_count')::bigint,
          (l.apify_metadata->>'video_view_count')::bigint,
          l.apify_views,
          0
        ) as views,
        COALESCE(
          (l.apify_metadata->>'diggCount')::bigint,
          (l.apify_metadata->>'likeCount')::bigint,
          (l.apify_metadata->>'likesCount')::bigint,
          (l.apify_metadata->>'likes')::bigint,
          (l.apify_metadata->>'like_count')::bigint,
          (l.apify_metadata->>'likes_count')::bigint,
          l.apify_likes,
          0
        ) as likes,
        COALESCE(
          (l.apify_metadata->>'commentCount')::bigint,
          (l.apify_metadata->>'commentsCount')::bigint,
          (l.apify_metadata->>'comments')::bigint,
          (l.apify_metadata->>'comment_count')::bigint,
          (l.apify_metadata->>'comments_count')::bigint,
          l.apify_comments,
          0
        ) as comments,
        COALESCE(
          (l.apify_metadata->>'shareCount')::bigint,
          (l.apify_metadata->>'shares')::bigint,
          (l.apify_metadata->>'share_count')::bigint,
          (l.apify_metadata->>'shares_count')::bigint,
          l.apify_shares,
          0
        ) as shares
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      WHERE vt.trend_id = $1
        AND l.video_url IS NOT NULL
        AND l.video_url != ''
    `;
    
    const params = [id];
    // Only filter by user_id if trend is not approved and user is not owner/admin
    if (!isShareable && !isTrendOwner && !isAdmin) {
      query += ` AND l.user_id = $2`;
      params.push(userId);
    }
    
    query += ` ORDER BY 
        (COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'videoViewCount')::bigint,
          (l.apify_metadata->>'viewCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          (l.apify_metadata->>'views_count')::bigint,
          (l.apify_metadata->>'video_view_count')::bigint,
          l.apify_views,
          0
        ) + 
        COALESCE(
          (l.apify_metadata->>'diggCount')::bigint,
          (l.apify_metadata->>'likeCount')::bigint,
          (l.apify_metadata->>'likesCount')::bigint,
          (l.apify_metadata->>'likes')::bigint,
          (l.apify_metadata->>'like_count')::bigint,
          (l.apify_metadata->>'likes_count')::bigint,
          l.apify_likes,
          0
        ) + 
        COALESCE(
          (l.apify_metadata->>'commentCount')::bigint,
          (l.apify_metadata->>'commentsCount')::bigint,
          (l.apify_metadata->>'comments')::bigint,
          (l.apify_metadata->>'comment_count')::bigint,
          (l.apify_metadata->>'comments_count')::bigint,
          l.apify_comments,
          0
        ) + 
        COALESCE(
          (l.apify_metadata->>'shareCount')::bigint,
          (l.apify_metadata->>'shares')::bigint,
          (l.apify_metadata->>'share_count')::bigint,
          (l.apify_metadata->>'shares_count')::bigint,
          l.apify_shares,
          0
        )) DESC
      LIMIT 3`;
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      videos: result.rows
    });
  } catch (error) {
    console.error('Error fetching top videos from trend:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch top videos from trend'
    });
  }
});

/**
 * GET /api/trend-spotter/sample-videos
 * Get 5 sample viral videos for Swipe File: 3 TikTok + 2 Instagram (one per trend each).
 */
router.get('/sample-videos', async (req, res) => {
  try {
    const { userId } = req.query;
    const isAdmin = await isAdminUser(req);

    const trendsResult = await pool.query(
      `SELECT id, trend_name FROM t_trend_spotter_templates WHERE status = 'approved' ORDER BY id DESC LIMIT 15`
    );
    const trendRows = trendsResult.rows;
    if (trendRows.length === 0) {
      return res.json({ success: true, videos: [] });
    }

    const seenTiktokIds = new Set();
    const seenIgIds = new Set();
    const tiktokVideos = [];
    const igVideos = [];

    for (const { id: trendId, trend_name: trendName } of trendRows) {
      if (tiktokVideos.length >= 3 && igVideos.length >= 2) break;

      if (tiktokVideos.length < 3) {
        const tiktokResult = await pool.query(
          `SELECT 
            l.*,
            (SELECT trend_name FROM t_trend_spotter_templates WHERE id = $1) as sample_trend_name
           FROM t_trend_spotter_library l
           INNER JOIN t_video_trends vt ON l.id = vt.video_id
           WHERE vt.trend_id = $1
             AND l.video_url IS NOT NULL
             AND l.video_url != ''
             AND LOWER(COALESCE(l.platform, '')) = 'tiktok'
           ORDER BY 
             COALESCE(
               (l.apify_metadata->>'playCount')::bigint,
               (l.apify_metadata->>'viewCount')::bigint,
               (l.apify_metadata->>'views')::bigint,
               l.apify_views,
               0
             ) + COALESCE(
               (l.apify_metadata->>'diggCount')::bigint,
               (l.apify_metadata->>'likeCount')::bigint,
               (l.apify_metadata->>'likes')::bigint,
               l.apify_likes,
               0
             ) DESC
           LIMIT 3`,
          [trendId]
        );
        for (const row of tiktokResult.rows) {
          if (tiktokVideos.length >= 3) break;
          if (seenTiktokIds.has(row.id)) continue;
          seenTiktokIds.add(row.id);
          tiktokVideos.push({
            ...row,
            is_sample: true,
            sample_trend_name: row.sample_trend_name || trendName || null
          });
          break;
        }
      }

      if (igVideos.length < 2) {
        const igResult = await pool.query(
          `SELECT 
            l.*,
            (SELECT trend_name FROM t_trend_spotter_templates WHERE id = $1) as sample_trend_name
           FROM t_trend_spotter_library l
           INNER JOIN t_video_trends vt ON l.id = vt.video_id
           WHERE vt.trend_id = $1
             AND l.video_url IS NOT NULL
             AND l.video_url != ''
             AND LOWER(COALESCE(l.platform, '')) = 'instagram'
           ORDER BY 
             COALESCE(
               (l.apify_metadata->>'playCount')::bigint,
               (l.apify_metadata->>'viewCount')::bigint,
               (l.apify_metadata->>'views')::bigint,
               l.apify_views,
               0
             ) + COALESCE(
               (l.apify_metadata->>'diggCount')::bigint,
               (l.apify_metadata->>'likeCount')::bigint,
               (l.apify_metadata->>'likes')::bigint,
               l.apify_likes,
               0
             ) DESC
           LIMIT 3`,
          [trendId]
        );
        for (const row of igResult.rows) {
          if (igVideos.length >= 2) break;
          if (seenIgIds.has(row.id)) continue;
          seenIgIds.add(row.id);
          igVideos.push({
            ...row,
            is_sample: true,
            sample_trend_name: row.sample_trend_name || trendName || null
          });
          break;
        }
      }
    }

    const videos = [...tiktokVideos, ...igVideos];
    res.json({ success: true, videos });
  } catch (error) {
    console.error('Error fetching sample videos:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch sample videos'
    });
  }
});

/**
 * POST /api/trend-spotter/content-board/briefs/:id/collaborators
 * Add a collaborator to a brief
 */
router.post('/content-board/briefs/:id/collaborators', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, permission, ownerEmail } = req.body;
    
    if (!userId || !permission) {
      return res.status(400).json({
        success: false,
        error: 'User ID and permission are required'
      });
    }
    
    // Get brief details for email notification
    const briefResult = await pool.query(`
      SELECT b.*, u.email as owner_email
      FROM t_content_board_briefs b
      LEFT JOIN users u ON b.user_id = u.email
      WHERE b.id = $1
    `, [id]);
    
    if (briefResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Brief not found'
      });
    }
    
    const brief = briefResult.rows[0];
    
    await pool.query(`
      INSERT INTO t_brief_collaborators (brief_id, user_id, permission)
      VALUES ($1, $2, $3)
      ON CONFLICT (brief_id, user_id) DO UPDATE SET permission = $3
    `, [id, userId, permission]);
    
    // Send email notification to the collaborator
    try {
      const nodemailer = require('nodemailer');
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587'),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASSWORD
        }
      });
      
      const permissionLabels = {
        view: 'view',
        comment: 'comment',
        edit: 'edit'
      };
      
      const permissionText = permissionLabels[permission] || permission;
      const ownerName = ownerEmail || brief.owner_email || 'a team member';
      
      const emailHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #06b6d4 0%, #3b82f6 100%); color: white; padding: 20px; border-radius: 8px 8px 0 0; }
            .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
            .button { display: inline-block; padding: 12px 24px; background: #06b6d4; color: white; text-decoration: none; border-radius: 6px; margin-top: 20px; }
            .permission-badge { display: inline-block; padding: 4px 12px; background: #e0f2fe; color: #0369a1; border-radius: 4px; font-weight: 600; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>You've been invited to collaborate!</h1>
            </div>
            <div class="content">
              <p>Hi there,</p>
              <p><strong>${ownerName}</strong> has invited you to collaborate on a content idea in ShowStop TrendSpotter.</p>
              
              <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #06b6d4;">
                <h3 style="margin-top: 0;">"${brief.angle || 'Content Idea'}"</h3>
                <p style="color: #666; margin-bottom: 0;">You have been granted <span class="permission-badge">${permissionText}</span> access.</p>
              </div>
              
              <p>You can now:</p>
              <ul>
                ${permission === 'view' ? '<li>View the brief and comments</li>' : ''}
                ${permission === 'comment' ? '<li>View the brief and add comments</li>' : ''}
                ${permission === 'edit' ? '<li>Edit all content, add comments, and move between stages</li>' : ''}
              </ul>
              
              <a href="${process.env.APP_URL || 'https://app.showstop.ai'}/trend-spotter?view=board" class="button">Open Content Board</a>
              
              <p style="margin-top: 30px; color: #666; font-size: 14px;">
                If you don't have an account yet, you'll need to sign up with this email address first.
              </p>
            </div>
          </div>
        </body>
        </html>
      `;
      
      const emailText = `
You've been invited to collaborate!

${ownerName} has invited you to collaborate on a content idea in ShowStop TrendSpotter.

"${brief.angle || 'Content Idea'}"

You have been granted ${permissionText} access.

Open Content Board: ${process.env.APP_URL || 'https://app.showstop.ai'}/trend-spotter?view=board

If you don't have an account yet, you'll need to sign up with this email address first.
      `;
      
      await transporter.sendMail({
        from: `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
        to: userId,
        subject: `You've been invited to collaborate on "${brief.angle || 'Content Idea'}"`,
        text: emailText,
        html: emailHtml
      });
      
      console.log(`✅ Collaboration email sent to ${userId}`);
    } catch (emailError) {
      // Don't fail the request if email fails, just log it
      console.error('Error sending collaboration email:', emailError);
    }
    
    res.json({
      success: true,
      message: 'Collaborator added'
    });
  } catch (error) {
    console.error('Error adding collaborator:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to add collaborator'
    });
  }
});

/**
 * DELETE /api/trend-spotter/content-board/briefs/:id/collaborators/:collaboratorId
 * Remove a collaborator from a brief
 */
router.delete('/content-board/briefs/:id/collaborators/:collaboratorId', async (req, res) => {
  try {
    const { id, collaboratorId } = req.params;
    const { userId } = req.query; // Owner's userId to verify permission
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if user is the owner of the brief
    const briefCheck = await pool.query(`
      SELECT user_id FROM t_content_board_briefs WHERE id = $1
    `, [id]);
    
    if (briefCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Brief not found'
      });
    }
    
    if (briefCheck.rows[0].user_id !== userId) {
      return res.status(403).json({
        success: false,
        error: 'Only the owner can remove collaborators'
      });
    }
    
    await pool.query(`
      DELETE FROM t_brief_collaborators 
      WHERE brief_id = $1 AND user_id = $2
    `, [id, collaboratorId]);
    
    res.json({
      success: true,
      message: 'Collaborator removed'
    });
  } catch (error) {
    console.error('Error removing collaborator:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to remove collaborator'
    });
  }
});

/**
 * POST /api/trend-spotter/content-board/briefs/:id/comments
 * Add a comment to a brief
 */
router.post('/content-board/briefs/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, userName, commentText } = req.body;
    
    if (!userId || !commentText) {
      return res.status(400).json({
        success: false,
        error: 'User ID and comment text are required'
      });
    }
    
    const result = await pool.query(`
      INSERT INTO t_brief_comments (brief_id, user_id, user_name, comment_text)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [id, userId, userName || 'User', commentText]);
    
    res.json({
      success: true,
      comment: result.rows[0]
    });
  } catch (error) {
    console.error('Error adding comment:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to add comment'
    });
  }
});

/**
 * POST /api/trend-spotter/generate-ideas
 * Generate AI ideas based on a trend for a brand
 */
router.post('/generate-ideas', async (req, res) => {
  try {
    const { trendId, userId, brandName, feedback } = req.body;

    if (!trendId || !userId) {
      return res.status(400).json({
        success: false,
        error: 'Trend ID and User ID required'
      });
    }
    
    // Check if user has exceeded limits (skip for admin)
    const isAdmin = await isAdminUser(req);
    console.log('🔍 Generate ideas - checking limits for userId:', userId, 'isAdmin:', isAdmin);
    
    if (!isAdmin) {
      const limits = await checkUserLimits(userId);
      console.log('   Limits result:', limits);
      
      // Check specifically for idea limit (even if video limit is also exceeded)
      // We need to check the ideaCount directly since checkUserLimits might return video_limit first
      if (limits.exceeded) {
        // If idea limit is exceeded, block regardless of which reason was returned
        if (limits.ideaCount >= 5 || limits.reason === 'idea_limit') {
          console.log('🚫 Daily idea limit exceeded! Blocking idea generation. Daily idea count:', limits.ideaCount);
          const limitResetsAt = limits.limitResetsAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
          return res.status(403).json({
            success: false,
            error: 'idea_limit_exceeded',
            message: `You've reached your daily limit of 5 ideas. Wait until tomorrow or upgrade to continue.`,
            ideaCount: limits.ideaCount,
            limit: 5,
            limitType: 'daily',
            limitResetsAt: limitResetsAt,
            requiresPayment: true
          });
        }
      }
      console.log('✅ User within idea limits, allowing generation. Idea count:', limits.ideaCount);
    } else {
      console.log('✅ Admin user, skipping limit check');
    }

    // Get brand settings from user input (Brand page)
    let brandSettings = {
      brand_name: '',
      brand_description: '',
      target_audience: '',
      content_themes: ''
    };
    
    try {
      const brandResult = await pool.query(
        'SELECT * FROM t_brand_settings WHERE user_id = $1',
        [userId]
      );
      if (brandResult.rows.length > 0) {
        brandSettings = {
          brand_name: brandResult.rows[0].brand_name || '',
          brand_description: brandResult.rows[0].brand_description || '',
          target_audience: brandResult.rows[0].target_audience || '',
          content_themes: brandResult.rows[0].content_themes || ''
        };
      }
    } catch (err) {
      console.warn('Could not fetch brand settings:', err.message);
    }
    
    // If no brand name is set, use a generic placeholder
    if (!brandSettings.brand_name || brandSettings.brand_name.trim() === '') {
      brandSettings.brand_name = 'Your Brand';
    }

    // Get the trend - allow using any approved trend (shareable) or user's own trends
    // isAdmin is already declared above
    const trendResult = await pool.query(
      isAdmin
        ? 'SELECT * FROM t_trend_spotter_templates WHERE id = $1'
        : 'SELECT * FROM t_trend_spotter_templates WHERE id = $1 AND (status = \'approved\' OR user_id = $2)',
      isAdmin ? [trendId] : [trendId, userId]
    );

    if (trendResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Trend not found or not accessible. Only approved trends are shareable.'
      });
    }

    const trend = trendResult.rows[0];

    // Parse JSONB fields
    let hook = trend.hook;
    if (typeof hook === 'string') {
      try {
        hook = JSON.parse(hook);
      } catch (e) {
        hook = {};
      }
    }

    let template = trend.template;
    if (typeof template === 'string') {
      try {
        template = JSON.parse(template);
      } catch (e) {
        template = {};
      }
    }

    let optimizationCues = trend.optimization_cues;
    if (typeof optimizationCues === 'string') {
      try {
        optimizationCues = JSON.parse(optimizationCues);
      } catch (e) {
        optimizationCues = {};
      }
    }

    // Use Claude to generate ideas
    const Anthropic = require('@anthropic-ai/sdk');
    const anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY
    });

    // Build trend template string (include new fields when present)
    const soundObj = trend.trend_anchor && (typeof trend.trend_anchor === 'string' ? (() => { try { return JSON.parse(trend.trend_anchor); } catch (e) { return {}; } })() : trend.trend_anchor);
    const soundStr = soundObj?.sound ? `TikTok audio: ${soundObj.sound.tiktok_audio_name || '—'}; Instagram audio: ${soundObj.sound.instagram_audio_name || '—'}` : '';
    const trendTemplate = `**Name:** ${trend.trend_name}
${trend.trend_summary ? `**Summary:** ${trend.trend_summary}` : ''}
**Hook:** Visual: ${hook?.visual || ''} | Text: ${hook?.text_overlay || ''} | Sound: ${hook?.sound || ''}
**Template:** Visual: ${template?.visual || ''} | Text overlay: ${template?.text_overlay || ''} | Sound: ${template?.sound || ''}
${soundStr ? `**Sound guidance:** ${soundStr}` : ''}
${trend.how_to_use ? `**How to use:** ${trend.how_to_use}` : ''}
${trend.why_it_works ? `**Why it works:** ${trend.why_it_works}` : ''}`;

    const prompt = `You are a social media content expert helping brands create viral short-form video content. Your job is to generate creative variations of a trending format tailored to a specific brand and audience.

Your goal is **not to invent a new format**, but to adapt a proven trend using **recognizable human situations** that the brand's audience experiences.

The best ideas should feel like **native internet humor first and brand-relevant second.**

---

## IMPORTANT GUIDELINES

### 1. Do not reinvent the trend format

The trend template's execution style is the constant. Preserve the core structure, pacing, shot flow, and overall content pattern.

Your job is to **swap in new situations**, not create a new format.

---

### 2. Start from real human situations

Always begin with a **recognizable social moment** before thinking about the brand.

Good source material includes:

* misunderstandings
* awkward moments
* generational differences
* mixed signals
* competition
* social hierarchy
* small wins or embarrassments
* habits people repeat
* things people pretend to understand
* subtle flirting or posturing
* everyday frustrations
* routines and rituals
* friend group dynamics

The audience should immediately think:

"that's exactly what happens."

---

### 3. Use the brand as context, not the punchline

The brand's world should act as the **setting**, not the entire joke.

Avoid ideas that only exist because of the brand's product or premise.

The situation should still be funny even if the brand were removed.

---

### 4. Avoid "on-the-nose" brand concepts

Do NOT center ideas around:

* product features
* the brand's tagline
* explaining the product
* marketing messages
* campaign slogans

Avoid angles that sound like advertisements disguised as trends.

The content should feel like something a **creator would naturally post**, not something a marketing team invented.

---

### 5. Favor specific, filmable moments

The angle must describe a **clear, filmable social situation**.

Good angles usually involve:

* one person asking a question
* someone misunderstanding something
* people interpreting the same signal differently
* a literal meaning vs a social meaning
* one person being serious and another being playful
* someone pretending to know what's going on

These moments are simple but recognizable.

---

### 6. The angle must be instantly clear

The angle should be **1–2 short sentences** describing the situation.

It should read like a creator's premise or caption, not a strategy explanation.

Do NOT include reasoning, analysis, or marketing language.

Do NOT write things like:

* "this taps into"
* "this works because"
* "the humor comes from"

Just describe the moment.

---

### 7. Keep the humor grounded in reality

Favor **small, relatable behaviors** rather than big conceptual jokes.

Examples of strong situational humor include:

* misunderstanding gestures
* misreading signals
* generational interpretation differences
* social awkwardness
* competitive dynamics
* subtle flirting
* pretending to understand something
* small ego victories
* mild embarrassment

The more ordinary the situation, the more relatable it becomes.

---

### 8. Adapt the trend format faithfully

Extract the repeatable execution pattern from the trend template:

* framing
* pacing
* gestures
* speaker structure
* shot flow
* text pattern
* sound behavior

Then plug the new situation into that structure.

Do not change the format into a different style of video.

---

### 9. Keep ideas easy to produce

Assume a **solo creator or small team**.

Avoid:

* large casts
* expensive sets
* complex props
* heavy editing
* VFX

Use everyday locations and simple staging.

---

### 10. Tone and style

Write clearly and concisely.

Avoid:

* marketing language
* buzzwords
* brand messaging
* long explanations

The output should feel culturally aware, casual, and creator-native.

---

## INPUTS

### TREND TEMPLATE

You will receive a trend template including:

* hook
* structure
* visual pattern
* sound guidance
* text behavior
* pacing cues

Your job is to extract the **repeatable creative pattern** and generate variations that follow the same format.

---

### BRAND DETAILS

Brand Name: ${brandSettings.brand_name}

Brand Description: ${brandSettings.brand_description || 'Not specified'}

Target Audience: ${brandSettings.target_audience || 'Not specified'}

Content Tone: ${brandSettings.content_themes || 'Not specified'}

Use this information to understand the audience's culture and behaviors, but do not force the brand premise into every idea.

---

### TREND TEMPLATE CONTENT

${trendTemplate}

---

${feedback && feedback.trim() ? `Optional: USER FEEDBACK / ADDITIONAL DIRECTION
${feedback.trim()}

Incorporate this feedback into the generated ideas if provided.

---` : ''}

## OUTPUT FORMAT

Generate exactly **5 variations**.

Each variation must have a **meaningfully different situational angle**.

Return ONLY a JSON array with this structure:

[
  {
    "angle": "1–2 short sentences describing a specific, recognizable situation the audience experiences. Must be instantly understandable and filmable.",
    "template": {
      "visual": {
        "people_characters": "Who appears on screen. Be specific about roles or types of people.",
        "locations": "Where the video is filmed.",
        "shots": [
          "Concrete shot 1",
          "Concrete shot 2",
          "Concrete shot 3"
        ]
      },
      "text_overlay": "Repeatable overlay pattern using [VARIABLES], or \\\"\\\" if not used.",
      "sound": {
        "music": {
          "track": {
            "tiktok_audio_name": "Exact audio name if consistent across the trend. Otherwise \\\"\\\".",
            "instagram_audio_name": "Exact audio name if consistent across the trend. Otherwise \\\"\\\"."
          }
        },
        "voiceover": {
          "script": [
            "Line 1",
            "Line 2"
          ]
        },
        "sound_effects": [
          "Description of sound effect"
        ]
      }
    },
    "caption": "Ready-to-post caption with emoji",
    "notes": "Brief production notes: location, props, timing, or considerations"
  }
]

---

## SOUND RULES

1. The sound field must always include:

* music
* voiceover
* sound_effects

2. Populate music.track only if the trend consistently uses a specific track.

3. Populate voiceover.script only if the format includes voiceover.

4. Populate sound_effects only if meaningful to the trend.

5. If unused, return empty fields.

---

## VISUAL RULES

1. Clearly describe who appears on screen.

2. Clearly describe where the video takes place.

3. Shots must be concrete and ordered.

4. Follow the pacing and structure of the original trend.

---

## HARD CONSTRAINTS

1. Return ONLY the JSON array. No markdown or commentary.

2. Generate exactly **5 variations**.

3. Angles must prioritize **relatable situations over brand messaging**.

4. The idea should feel like **something observed in real life**, not invented for a campaign.

5. Keep everything short, specific, and easy to film.

6. Stay faithful to the original trend format.`;

    // Generate 5 ideas in one request
    console.log('🚀 Generating 5 ideas in batch...');
    const message = await anthropic.messages.create({
      model: "claude-opus-4-5-20251101",
      max_tokens: 16384,
      messages: [{
        role: "user",
        content: prompt
      }]
    });
    
    // Handle response structure - regular Claude response
    let text = '';
    if (message.content && message.content.length > 0) {
      // Get text content directly
      if (message.content[0].text) {
        text = message.content[0].text;
      } else if (message.content[0].type === 'text') {
        text = message.content[0].text || '';
      }
    }

    if (!text) {
      console.error('No text content found in response:', JSON.stringify(message.content, null, 2));
      throw new Error('No text content in AI response');
    }

    // Clean up JSON if wrapped in markdown
    text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

    let ideas;
    try {
      ideas = JSON.parse(text);
      if (!Array.isArray(ideas)) {
        ideas = [ideas];
      }
      // Normalize: ensure .shots exists for frontend (new format has template.visual.shots)
      ideas = ideas.map((idea) => {
        if (!idea.shots && idea.template?.visual?.shots) {
          return { ...idea, shots: idea.template.visual.shots };
        }
        return idea;
      });
    } catch (parseError) {
      console.error('Failed to parse ideas JSON:', text.substring(0, 200));
      // Fallback: create a simple idea structure
      ideas = [{
        angle: `Content idea based on ${trend.trend_name}`,
        shots: ['Opening shot', 'Main action', 'Closing shot'],
        caption: template?.text_overlay || 'Your caption here',
        notes: 'Production notes'
      }];
    }
    
    console.log(`✅ All 5 ideas generated successfully`);

    // Count this generation toward daily limit (even if user never adds any to board)
    const numIdeas = Array.isArray(ideas) ? ideas.length : 0;
    if (numIdeas > 0 && userId) {
      try {
        await pool.query(
          `INSERT INTO t_daily_idea_generations (user_id, generation_date, ideas_generated)
           VALUES ($1, CURRENT_DATE, $2)
           ON CONFLICT (user_id, generation_date)
           DO UPDATE SET ideas_generated = t_daily_idea_generations.ideas_generated + EXCLUDED.ideas_generated`,
          [userId, numIdeas]
        );
      } catch (e) {
        console.warn('Could not record idea generation count:', e.message);
      }
    }

    res.json({
      success: true,
      ideas: ideas,
      estimatedTime: 40 // 40 seconds timer
    });

  } catch (error) {
    console.error('Error generating ideas:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate ideas'
    });
  }
});

/**
 * POST /api/trend-spotter/generate-ideas-from-video
 * Generate AI ideas from a single reference video (Single Video > Brief creation). Used when the video has no trend assigned.
 */
router.post('/generate-ideas-from-video', async (req, res) => {
  try {
    const { videoId, userId, feedback } = req.body;

    if (!videoId || !userId) {
      return res.status(400).json({
        success: false,
        error: 'Video ID and User ID required'
      });
    }

    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      const limits = await checkUserLimits(userId);
      if (limits.exceeded && (limits.ideaCount >= 5 || limits.reason === 'idea_limit')) {
        const limitResetsAt = limits.limitResetsAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        return res.status(403).json({
          success: false,
          error: 'idea_limit_exceeded',
          message: `You've reached your daily limit of 5 ideas. Wait until tomorrow or upgrade to continue.`,
          ideaCount: limits.ideaCount,
          limit: 5,
          limitType: 'daily',
          limitResetsAt: limitResetsAt,
          requiresPayment: true
        });
      }
    }

    const videoResult = await pool.query(
      'SELECT * FROM t_trend_spotter_library WHERE id = $1 AND user_id = $2',
      [videoId, userId]
    );
    if (videoResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Video not found or unauthorized'
      });
    }
    const video = videoResult.rows[0];

    let apifyMeta = video.apify_metadata;
    if (typeof apifyMeta === 'string') {
      try {
        apifyMeta = JSON.parse(apifyMeta);
      } catch (e) {
        apifyMeta = {};
      }
    }
    const caption = video.apify_caption || apifyMeta?.text || apifyMeta?.caption || '';
    let hashtags = video.apify_hashtags;
    if (Array.isArray(hashtags)) {
      hashtags = hashtags.join(' ');
    } else if (typeof hashtags !== 'string' && apifyMeta?.hashtags) {
      hashtags = Array.isArray(apifyMeta.hashtags) ? apifyMeta.hashtags.join(' ') : String(apifyMeta.hashtags || '');
    } else {
      hashtags = typeof hashtags === 'string' ? hashtags : '';
    }

    const videoContent = `**Audio analysis:**
${video.audio_description || 'Not available.'}

**Visual analysis:**
${video.visual_description || 'Not available.'}

**Most distinct thing:**
${video.most_distinct_thing || 'Not specified.'}

**Text overlay:**
${video.text_overlay_description || 'Not specified.'}

**Original caption:**
${caption || 'None.'}

**Hashtags:**
${hashtags || 'None.'}`;

    let brandSettings = {
      brand_name: '',
      brand_description: '',
      target_audience: '',
      content_themes: ''
    };
    try {
      const brandResult = await pool.query(
        'SELECT * FROM t_brand_settings WHERE user_id = $1',
        [userId]
      );
      if (brandResult.rows.length > 0) {
        brandSettings = {
          brand_name: brandResult.rows[0].brand_name || '',
          brand_description: brandResult.rows[0].brand_description || '',
          target_audience: brandResult.rows[0].target_audience || '',
          content_themes: brandResult.rows[0].content_themes || ''
        };
      }
    } catch (err) {
      console.warn('Could not fetch brand settings:', err.message);
    }
    if (!brandSettings.brand_name || !brandSettings.brand_name.trim()) {
      brandSettings.brand_name = 'Your Brand';
    }

    const Anthropic = require('@anthropic-ai/sdk');
    const anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY
    });

    const prompt = `You are a social media content expert helping brands create viral short-form video content. Your job is to generate creative variations of a single reference video, tailored to a specific brand and audience.

Your goal is to replicate the creative DNA of the reference video while swapping in new, relatable situations from the brand's audience and culture.

The best ideas should feel like native internet humor first and brand-relevant second.

## IMPORTANT GUIDELINES

### Do not reinvent the format

The reference video's execution style is the constant. Preserve the core structure, pacing, shot flow, and overall content pattern. Your job is to swap in new situations that fit the brand's audience.

### Identify what must stay the same vs what should change

From the reference video, extract the repeatable creative structure. This may include:

* the visual framing
* number and order of shots
* pacing and cuts
* gestures or movements
* speaker roles
* text overlay structure
* audio pattern
* comedic timing

These elements should remain consistent across variations.

What should change:

* the situation or premise
* the characters or roles
* the context specific to the brand's audience
* the exact dialogue or text content

Think of the reference video as a template where the structure stays the same but the situation changes.

### Start with real human situations

Always begin with a recognizable social moment before thinking about the brand.

Good source material includes:

* misunderstandings
* awkward moments
* generational differences
* mixed signals
* competition
* social hierarchy
* small wins or embarrassments
* habits people repeat
* things people pretend to understand
* subtle flirting or posturing
* everyday frustrations
* routines and rituals
* friend group dynamics

The audience should immediately think: "that's exactly what happens."

### Use the brand as context, not the punchline

The brand's world should act as the setting, not the entire joke.

Avoid ideas that only exist because of the brand's product or premise. The situation should still be funny even if the brand were removed.

### Avoid "on-the-nose" brand concepts

Do NOT center ideas around:

* product features
* the brand's tagline
* explaining the product
* marketing messages
* campaign slogans

Avoid angles that sound like advertisements disguised as trends.

The content should feel like something a creator would naturally post.

### Favor specific, filmable moments

The angle must describe a clear, filmable social situation.

Good angles often involve:

* one person asking a question
* someone misunderstanding something
* people interpreting the same signal differently
* literal meaning vs social meaning
* one person being serious and another being playful
* someone pretending to know what's happening

These moments are simple but highly relatable.

### The angle must be instantly clear

The angle should be 1–2 short sentences describing the situation.

It should read like a creator's premise or caption, not a strategy explanation.

Do NOT include reasoning or meta commentary such as:

* "this taps into"
* "this works because"
* "the humor comes from"

Just describe the moment.

### Keep the humor grounded in reality

Favor small, relatable behaviors over big conceptual jokes.

Examples include:

* misunderstanding gestures
* misreading signals
* generational interpretation differences
* social awkwardness
* competitive dynamics
* subtle flirting
* pretending to understand something
* small ego victories
* mild embarrassment

The more ordinary the situation, the more relatable it becomes.

### Adapt the reference video faithfully

Analyze the reference video to identify the repeatable creative pattern, including:

* camera framing
* number of shots
* sequence of actions
* rhythm and pacing
* character roles
* text behavior
* audio usage

Then plug the new situation into that same structure.

Do not change the format into a completely different style of video.

### Keep ideas easy to produce

Assume a solo creator or small team.

Avoid:

* large casts
* expensive sets
* complex props
* heavy editing
* VFX

Use everyday locations and simple staging.

### Tone and style

Write clearly and concisely.

Avoid marketing language, buzzwords, or brand messaging.

The output should feel culturally aware, casual, and creator-native.

## INPUTS

### REFERENCE VIDEO

You will receive one video's content including:

* audio analysis
* visual analysis
* most distinct thing
* text overlay
* original caption
* hashtags

Your job is to identify the repeatable format in that single video and create brand-specific variations that follow the same execution style.

### BRAND DETAILS

Brand Name: ${brandSettings.brand_name}

Brand Description: ${brandSettings.brand_description || 'Not specified'}

Target Audience: ${brandSettings.target_audience || 'Not specified'}

Content Tone: ${brandSettings.content_themes || 'Not specified'}

Use this information to understand the audience's culture, humor, and behaviors. Do not force the brand premise into every idea.

### REFERENCE VIDEO CONTENT

${videoContent}
${feedback && String(feedback).trim() ? `

Optional: USER FEEDBACK / ADDITIONAL DIRECTION
${String(feedback).trim()}

Incorporate this feedback into the generated ideas if provided.` : ''}

## OUTPUT FORMAT

Generate exactly 5 variations. Each variation must have a meaningfully different situational angle.

Return ONLY a JSON array with this structure:

[
  {
    "angle": "1–2 short sentences describing a specific, recognizable situation the audience experiences. Must be instantly understandable and filmable.",
    "template": {
      "visual": {
        "people_characters": "Who is in the video. Be specific about the type of people, roles, or characters on screen.",
        "locations": "Where the video is filmed. List the main location or sequence of locations.",
        "shots": [
          "Concrete shot 1",
          "Concrete shot 2",
          "Concrete shot 3"
        ]
      },
      "text_overlay": "Repeatable text overlay structure adapted for the brand, using [VARIABLES], or \\\"\\\" if not used.",
      "sound": {
        "music": {
          "track": {
            "tiktok_audio_name": "Exact audio file name used in TikTok examples, if the videos consistently use the same track. Otherwise return \\\"\\\".",
            "instagram_audio_name": "Exact audio file name used in Instagram examples, if the videos consistently use the same track. Otherwise return \\\"\\\"."
          }
        },
        "voiceover": {
          "script": [
            "Line 1",
            "Line 2"
          ]
        },
        "sound_effects": [
          "Description of sound effect 1",
          "Description of sound effect 2"
        ]
      }
    },
    "caption": "Ready-to-post caption with emoji",
    "notes": "Brief production notes: location, props, timing, or considerations"
  }
]

## SOUND RULES

The sound field must always be a JSON object with these keys: music, voiceover, sound_effects.

Populate music.track only if the format clearly depends on a consistent music track. Otherwise set both tiktok_audio_name and instagram_audio_name to empty strings.

Populate voiceover.script only if the format uses voiceover. If there is no voiceover, return an empty array.

Populate sound_effects only if sound effects are meaningfully part of the format. If none are needed, return an empty array.

Sound is multi-select by population, not by labels. Multiple sound types can be used at once by filling multiple fields.

## VISUAL RULES

visual.people_characters must clearly say who appears on screen.

visual.locations must clearly say where the video happens.

visual.shots must be a concrete ordered list of what to film. No vague summaries.

The shot structure should closely mirror the pacing and sequence of the reference video.

## HARD CONSTRAINTS

1. Return ONLY the JSON array. No markdown, no explanations, no commentary.

2. Generate exactly 5 variations.

3. Most variations must be lifestyle/culture-centric, not product-centric.

4. The angle must read like a finished idea for a video, not a clever line or justification.

5. Keep everything short, specific, and easy to film.

6. Stay faithful to the reference video's format. Do not change the content into a completely different style of video.

7. If the reference video's sound, movement, text behavior, or shot flow is a key part of the format, preserve that pattern in the output.`;

    const message = await anthropic.messages.create({
      model: 'claude-opus-4-5-20251101',
      max_tokens: 16384,
      messages: [{ role: 'user', content: prompt }]
    });

    let text = '';
    if (message.content && message.content.length > 0) {
      if (message.content[0].text) {
        text = message.content[0].text;
      } else if (message.content[0].type === 'text') {
        text = message.content[0].text || '';
      }
    }
    if (!text) {
      console.error('No text content in single-video ideas response');
      throw new Error('No text content in AI response');
    }

    text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    let ideas;
    try {
      ideas = JSON.parse(text);
      if (!Array.isArray(ideas)) ideas = [ideas];
      ideas = ideas.map((idea) => {
        const shots = idea.shots && idea.shots.length > 0
          ? idea.shots
          : (idea.template?.visual?.shots && idea.template.visual.shots.length > 0 ? idea.template.visual.shots : ['Opening shot', 'Main action', 'Closing shot']);
        const caption = (idea.caption && String(idea.caption).trim()) || (idea.template?.text_overlay && String(idea.template.text_overlay).trim()) || (caption && String(caption).trim()) || 'Your caption here';
        const notes = (idea.notes && String(idea.notes).trim()) || 'Production notes';
        return {
          ...idea,
          shots,
          caption,
          notes
        };
      });
    } catch (parseError) {
      console.error('Failed to parse single-video ideas JSON:', parseError.message);
      ideas = [{
        angle: 'Content idea inspired by the reference video',
        shots: ['Opening shot', 'Main action', 'Closing shot'],
        caption: caption || 'Your caption here',
        notes: 'Production notes'
      }];
    }

    // Count this generation toward daily limit (even if user never adds any to board)
    const numIdeas = Array.isArray(ideas) ? ideas.length : 0;
    if (numIdeas > 0 && userId) {
      try {
        await pool.query(
          `INSERT INTO t_daily_idea_generations (user_id, generation_date, ideas_generated)
           VALUES ($1, CURRENT_DATE, $2)
           ON CONFLICT (user_id, generation_date)
           DO UPDATE SET ideas_generated = t_daily_idea_generations.ideas_generated + EXCLUDED.ideas_generated`,
          [userId, numIdeas]
        );
      } catch (e) {
        console.warn('Could not record idea generation count (from video):', e.message);
      }
    }

    res.json({
      success: true,
      ideas,
      estimatedTime: 40
    });
  } catch (error) {
    console.error('Error generating ideas from video:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate ideas from video'
    });
  }
});

/**
 * GET /api/trend-spotter/brand-settings
 * Get brand settings for a user
 */
router.get('/brand-settings', async (req, res) => {
  try {
    const { userId } = req.query;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    const result = await pool.query(
      'SELECT * FROM t_brand_settings WHERE user_id = $1',
      [userId]
    );
    
    if (result.rows.length === 0) {
      return res.json({
        success: true,
        settings: null
      });
    }
    
    res.json({
      success: true,
      settings: result.rows[0]
    });
  } catch (error) {
    console.error('Error fetching brand settings:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch brand settings'
    });
  }
});

/**
 * POST /api/trend-spotter/brand-settings
 * Create or update brand settings for a user
 */
router.post('/brand-settings', async (req, res) => {
  try {
    const { userId, brand_name, brand_description, target_audience, content_themes, social_platform, social_handle } = req.body;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }
    
    // Check if settings exist
    const existing = await pool.query(
      'SELECT id FROM t_brand_settings WHERE user_id = $1',
      [userId]
    );
    
    if (existing.rows.length > 0) {
      // Update existing - check if social columns exist (for backward compatibility)
      const checkColumns = await pool.query(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_name = 't_brand_settings' AND column_name IN ('social_platform', 'social_handle')
      `);
      const hasSocialColumns = checkColumns.rows.length >= 2;
      
      if (hasSocialColumns) {
        const result = await pool.query(
          `UPDATE t_brand_settings 
           SET brand_name = $1, brand_description = $2, target_audience = $3, content_themes = $4, 
               social_platform = $5, social_handle = $6, updated_at = NOW()
           WHERE user_id = $7
           RETURNING *`,
          [brand_name || null, brand_description || null, target_audience || null, content_themes || null, 
           social_platform || null, social_handle || null, userId]
        );
        res.json({
          success: true,
          settings: result.rows[0]
        });
      } else {
        // Fallback: update without social columns
        const result = await pool.query(
          `UPDATE t_brand_settings 
           SET brand_name = $1, brand_description = $2, target_audience = $3, content_themes = $4, updated_at = NOW()
           WHERE user_id = $5
           RETURNING *`,
          [brand_name || null, brand_description || null, target_audience || null, content_themes || null, userId]
        );
        res.json({
          success: true,
          settings: result.rows[0]
        });
      }
    } else {
      // Create new - check if social columns exist
      const checkColumns = await pool.query(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_name = 't_brand_settings' AND column_name IN ('social_platform', 'social_handle')
      `);
      const hasSocialColumns = checkColumns.rows.length >= 2;
      
      if (hasSocialColumns) {
        const result = await pool.query(
          `INSERT INTO t_brand_settings (user_id, brand_name, brand_description, target_audience, content_themes, social_platform, social_handle)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [userId, brand_name || null, brand_description || null, target_audience || null, content_themes || null, 
           social_platform || null, social_handle || null]
        );
        res.json({
          success: true,
          settings: result.rows[0]
        });
      } else {
        // Fallback: insert without social columns
        const result = await pool.query(
          `INSERT INTO t_brand_settings (user_id, brand_name, brand_description, target_audience, content_themes)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [userId, brand_name || null, brand_description || null, target_audience || null, content_themes || null]
        );
        res.json({
          success: true,
          settings: result.rows[0]
        });
      }
    }
  } catch (error) {
    console.error('Error saving brand settings:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to save brand settings'
    });
  }
});

/**
 * POST /api/trend-spotter/brand-settings/populate
 * Fetch social profile data and generate brand settings suggestions using AI
 */
router.post('/brand-settings/populate', async (req, res) => {
  try {
    const { platform, handle } = req.body;
    
    if (!handle || !handle.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Handle is required'
      });
    }
    
    const platformLower = (platform || 'tiktok').toLowerCase();
    
    if (platformLower === 'tiktok') {
      const { fetchTiktokProfileVideos } = require('../../scripts/tiktok-profile-fetch');
      const { videos } = await fetchTiktokProfileVideos(handle.replace(/^@/, '').trim());
      
      if (!videos || videos.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'No videos found for this TikTok handle'
        });
      }
      
      // Use Gemini to analyze videos and generate brand settings
      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });
      
      // Prepare video data for analysis
      const videoSummaries = videos.slice(0, 10).map((v, i) => ({
        rank: i + 1,
        description: v.desc || '',
        hashtags: v.hashtags || [],
        music: v.musicName || null,
        views: v.impression || 0,
        likes: v.likes || 0
      }));
      
      const prompt = `Analyze this TikTok profile's content and suggest brand settings:

Profile handle: @${handle}
Top ${videoSummaries.length} videos:
${videoSummaries.map(v => `- ${v.description} | Hashtags: ${v.hashtags.join(', ')} | Music: ${v.music || 'N/A'} | Views: ${v.views} | Likes: ${v.likes}`).join('\n')}

Based on the video descriptions, hashtags, music, and engagement patterns, suggest:
1. Brand Name: A concise brand name (or use the handle if appropriate)
2. Brand Description: 2-3 sentences describing what the brand/content creator does, their niche, and what makes them unique
3. Target Audience: Demographics, interests, and behaviors of their audience based on content themes
4. Content Themes/Style: Tone, style, themes, and messaging approach (e.g., Humor, self-aware, casual, relatable)

Return ONLY a JSON object with these exact keys: brand_name, brand_description, target_audience, content_themes. No markdown, no explanation, just valid JSON.`;
      
      const result = await model.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      
      // Parse JSON from response (may have markdown code blocks)
      let suggestions;
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          suggestions = JSON.parse(jsonMatch[0]);
        } else {
          suggestions = JSON.parse(text);
        }
      } catch (e) {
        console.error('Failed to parse Gemini response:', text);
        return res.status(500).json({
          success: false,
          error: 'Failed to parse AI suggestions'
        });
      }
      
      res.json({
        success: true,
        suggestions: {
          brand_name: suggestions.brand_name || handle,
          brand_description: suggestions.brand_description || '',
          target_audience: suggestions.target_audience || '',
          content_themes: suggestions.content_themes || ''
        }
      });
    } else if (platformLower === 'instagram') {
      // Instagram profile scraper - use the same actor as posts but with profile input
      const { ApifyClient } = require('apify-client');
      const apifyClient = new ApifyClient({
        token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
      });
      
      // Instagram scraper actor ID (same as used for posts)
      const INSTAGRAM_ACTOR_ID = 'shu8hvrXbJbY3Eb9W';
      const handleClean = handle.replace(/^@/, '').trim();
      
      // Fetch Instagram profile posts - try using profile URL
      // The actor may need usernames array or directUrls with profile format
      let runResult;
      try {
        // Try with directUrls pointing to profile
        runResult = await apifyClient.actor(INSTAGRAM_ACTOR_ID).call({
          directUrls: [`https://www.instagram.com/${handleClean}/`],
          resultsType: 'posts',
          resultsLimit: 10
        });
      } catch (err) {
        // If that fails, try alternative input format
        console.warn('Instagram profile fetch attempt 1 failed, trying alternative:', err.message);
        runResult = await apifyClient.actor(INSTAGRAM_ACTOR_ID).call({
          usernames: [handleClean],
          resultsLimit: 10
        });
      }
      
      const { items } = await apifyClient.dataset(runResult.defaultDatasetId).listItems();
      
      if (!items || items.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'No posts found for this Instagram handle'
        });
      }
      
      // Normalize Instagram posts (similar to TikTok)
      const videoSummaries = items.slice(0, 10).map((item, i) => {
        const caption = item.caption || item.text || '';
        const hashtags = [];
        if (item.hashtags && Array.isArray(item.hashtags)) {
          hashtags.push(...item.hashtags.map(t => typeof t === 'string' ? t.replace('#', '') : (t && t.name) ? t.name.replace('#', '') : ''));
        }
        // Extract hashtags from caption
        if (caption) {
          const matches = caption.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
          if (matches) {
            hashtags.push(...matches.map(m => m.replace('#', '').trim()));
          }
        }
        const uniqueHashtags = [...new Set(hashtags)].filter(Boolean);
        
        return {
          rank: i + 1,
          description: caption.slice(0, 500),
          hashtags: uniqueHashtags,
          views: item.likesCount || item.likes || 0,
          likes: item.likesCount || item.likes || 0,
          comments: item.commentsCount || item.comments || 0
        };
      });
      
      // Use Gemini to analyze Instagram posts and generate brand settings
      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });
      
      const prompt = `Analyze this Instagram profile's content and suggest brand settings:

Profile handle: @${handleClean}
Top ${videoSummaries.length} posts:
${videoSummaries.map(v => `- ${v.description} | Hashtags: ${v.hashtags.join(', ')} | Likes: ${v.likes} | Comments: ${v.comments}`).join('\n')}

Based on the post captions, hashtags, and engagement patterns, suggest:
1. Brand Name: A concise brand name (or use the handle if appropriate)
2. Brand Description: 2-3 sentences describing what the brand/content creator does, their niche, and what makes them unique
3. Target Audience: Demographics, interests, and behaviors of their audience based on content themes
4. Content Themes/Style: Tone, style, themes, and messaging approach (e.g., Humor, self-aware, casual, relatable)

Return ONLY a JSON object with these exact keys: brand_name, brand_description, target_audience, content_themes. No markdown, no explanation, just valid JSON.`;
      
      const result = await model.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      
      // Parse JSON from response (may have markdown code blocks)
      let suggestions;
      try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          suggestions = JSON.parse(jsonMatch[0]);
        } else {
          suggestions = JSON.parse(text);
        }
      } catch (e) {
        console.error('Failed to parse Gemini response:', text);
        return res.status(500).json({
          success: false,
          error: 'Failed to parse AI suggestions'
        });
      }
      
      res.json({
        success: true,
        suggestions: {
          brand_name: suggestions.brand_name || handleClean,
          brand_description: suggestions.brand_description || '',
          target_audience: suggestions.target_audience || '',
          content_themes: suggestions.content_themes || ''
        }
      });
    } else {
      return res.status(400).json({
        success: false,
        error: 'Unsupported platform. Use "tiktok" or "instagram"'
      });
    }
  } catch (error) {
    console.error('Error populating brand settings:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to populate brand settings'
    });
  }
});

/**
 * GET /api/trend-spotter/weekly-digest
 * Get weekly trend digest - trends created between from/to dates with aggregated data
 */
router.get('/weekly-digest', async (req, res) => {
  try {
    const { from, to, days } = req.query;
    
    let startDate, endDate;
    if (from && to) {
      // Use provided from/to dates
      startDate = new Date(from);
      endDate = new Date(to);
      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);
    } else {
      // Fallback to days parameter
      const daysNum = parseInt(days) || 7;
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      startDate = new Date();
      startDate.setDate(startDate.getDate() - daysNum);
      startDate.setHours(0, 0, 0, 0);
    }
    
    // Get trends created in the last N days with aggregated stats
    const query = `
      SELECT 
        t.id, t.user_id, t.trend_name, t.source_urls, t.video_count, t.status, t.created_at,
        t.hook, t.trend_type, t.template, t.why_it_works,
        t.trend_summary, t.trend_elements, t.how_to_use, t.optimization_cues,
        u.name as submitter_name,
        u.email as submitter_email,
        COUNT(DISTINCT vt.video_id) as saved_count,
        COALESCE(SUM(
          COALESCE(
            (l.apify_metadata->>'playCount')::bigint,
            (l.apify_metadata->>'videoPlayCount')::bigint,
            (l.apify_metadata->>'videoViewCount')::bigint,
            (l.apify_metadata->>'viewCount')::bigint,
            (l.apify_metadata->>'views')::bigint,
            (l.apify_metadata->>'view_count')::bigint,
            (l.apify_metadata->>'views_count')::bigint,
            (l.apify_metadata->>'video_view_count')::bigint,
            l.apify_views,
            0
          )
        ), 0) as total_views,
        COALESCE(AVG(
          COALESCE(
            (l.apify_metadata->>'playCount')::bigint,
            (l.apify_metadata->>'videoPlayCount')::bigint,
            (l.apify_metadata->>'videoViewCount')::bigint,
            (l.apify_metadata->>'viewCount')::bigint,
            (l.apify_metadata->>'views')::bigint,
            (l.apify_metadata->>'view_count')::bigint,
            (l.apify_metadata->>'views_count')::bigint,
            (l.apify_metadata->>'video_view_count')::bigint,
            l.apify_views,
            0
          )
        ), 0) as avg_views
      FROM t_trend_spotter_templates t
      LEFT JOIN users u ON LOWER(u.email) = LOWER(t.user_id)
      LEFT JOIN t_video_trends vt ON t.id = vt.trend_id
      LEFT JOIN t_trend_spotter_library l ON vt.video_id = l.id
      WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
      GROUP BY t.id, t.user_id, t.trend_name, t.source_urls, t.video_count, t.status, t.created_at,
        t.hook, t.trend_type, t.template, t.why_it_works, t.trend_summary, t.trend_elements, t.how_to_use, t.optimization_cues, u.name, u.email
      ORDER BY t.created_at DESC
    `;
    
    const result = await pool.query(query, [startDate, endDate]);
    
    // Fetch top videos for each trend
    const trendsWithVideos = await Promise.all(result.rows.map(async (row) => {
      // Get top 3 videos for this trend
      const topVideosResult = await pool.query(`
        SELECT 
          l.id, l.video_url, l.source_url, l.platform, l.apify_metadata, l.apify_views, l.apify_likes, l.apify_comments,
          l.apify_author_username, l.apify_hashtags, l.apify_caption, l.apify_music_name, l.apify_music_author,
          l.visual_description, l.text_overlay_description, l.audio_description, l.most_distinct_thing,
          l.user_tags,
          COALESCE(
            (l.apify_metadata->>'playCount')::bigint,
            (l.apify_metadata->>'videoPlayCount')::bigint,
            (l.apify_metadata->>'videoViewCount')::bigint,
            (l.apify_metadata->>'viewCount')::bigint,
            (l.apify_metadata->>'views')::bigint,
            (l.apify_metadata->>'view_count')::bigint,
            (l.apify_metadata->>'views_count')::bigint,
            (l.apify_metadata->>'video_view_count')::bigint,
            l.apify_views,
            0
          ) as views
        FROM t_trend_spotter_library l
        INNER JOIN t_video_trends vt ON l.id = vt.video_id
        WHERE vt.trend_id = $1
          AND l.video_url IS NOT NULL
          AND l.video_url != ''
        ORDER BY views DESC
        LIMIT 3
      `, [row.id]);
      
      let template = row.template;
      if (template && typeof template === 'string') {
        try { template = JSON.parse(template); } catch (_) { template = {}; }
      }
      let optimizationCues = row.optimization_cues;
      if (optimizationCues && typeof optimizationCues === 'string') {
        try { optimizationCues = JSON.parse(optimizationCues); } catch (_) { optimizationCues = {}; }
      }
      let trendElements = row.trend_elements;
      if (trendElements && typeof trendElements === 'string') {
        try { trendElements = JSON.parse(trendElements); } catch (_) { trendElements = []; }
      }
      if (!Array.isArray(trendElements)) trendElements = [];
      return {
        id: row.id,
        trend_name: row.trend_name,
        status: row.status,
        created_at: row.created_at,
        submitter_name: row.submitter_name || row.submitter_email?.split('@')[0] || 'Unknown',
        submitter_email: row.submitter_email,
        video_count: parseInt(row.video_count) || 0,
        saved_count: parseInt(row.saved_count) || 0,
        total_views: parseInt(row.total_views) || 0,
        avg_views: Math.round(parseFloat(row.avg_views) || 0),
        trend_type: row.trend_type,
        hook: row.hook,
        template: template || {},
        why_it_works: row.why_it_works,
        trend_summary: row.trend_summary,
        trend_elements: trendElements,
        how_to_use: row.how_to_use,
        suggested_captions: (optimizationCues && Array.isArray(optimizationCues.suggestedCaptions)) ? optimizationCues.suggestedCaptions : [],
        source_urls: row.source_urls || [],
        top_videos: topVideosResult.rows.map(v => {
          // Extract author username from metadata if not in column
          let authorUsername = v.apify_author_username;
          let coverUrl = null;
          if (v.apify_metadata) {
            const meta = typeof v.apify_metadata === 'string' ? JSON.parse(v.apify_metadata) : v.apify_metadata;
            if (!authorUsername) {
              authorUsername = meta.authorMeta?.uniqueId ||
                             meta.authorMeta?.name ||
                             meta.author?.username ||
                             meta.username ||
                             null;
            }
            coverUrl = meta.dynamicCover || meta.originCover || meta.cover || meta.coverUrl || meta.cover_url || (meta.coverUrls && meta.coverUrls[0]) || null;
          }
          // Fallback to extracting from URL
          if (!authorUsername && v.source_url) {
            const urlMatch = v.source_url.match(/@([^\/\?]+)/);
            if (urlMatch) authorUsername = urlMatch[1];
          }
          
          return {
            id: v.id,
            video_url: v.video_url,
            source_url: v.source_url,
            platform: v.platform,
            views: parseInt(v.views) || 0,
            likes: parseInt(v.apify_likes) || 0,
            comments: parseInt(v.apify_comments) || 0,
            author_username: authorUsername || null,
            cover_url: coverUrl,
            coverUrl,
            // AI metadata fields
            visual_description: v.visual_description,
            text_overlay_description: v.text_overlay_description,
            audio_description: v.audio_description,
            most_distinct_thing: v.most_distinct_thing,
            // Apify metadata fields
            apify_hashtags: v.apify_hashtags || [],
            apify_caption: v.apify_caption,
            apify_music_name: v.apify_music_name,
            apify_music_author: v.apify_music_author,
            apify_metadata: v.apify_metadata,
            // User tags
            user_tags: v.user_tags || []
          };
        })
      };
    }));
    
    const trends = trendsWithVideos;
    
    // Calculate summary stats
    const summary = {
      total_trends: trends.length,
      approved_trends: trends.filter(t => t.status === 'approved').length,
      pending_trends: trends.filter(t => t.status === 'pending').length,
      total_videos: trends.reduce((sum, t) => sum + t.saved_count, 0),
      total_views: trends.reduce((sum, t) => sum + t.total_views, 0),
      avg_views_per_trend: trends.length > 0 ? Math.round(trends.reduce((sum, t) => sum + t.avg_views, 0) / trends.length) : 0,
      period_start: startDate.toISOString(),
      period_end: endDate.toISOString()
    };
    
    res.json({
      success: true,
      summary,
      trends
    });
  } catch (error) {
    console.error('Error fetching weekly digest:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch weekly digest'
    });
  }
});

module.exports = router;

