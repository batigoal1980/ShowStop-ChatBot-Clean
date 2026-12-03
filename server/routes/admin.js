const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const EmailAuthService = require('../services/emailAuth');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize email auth service
const emailAuth = new EmailAuthService();
const {
  getFullDigestForEmail,
  buildDigestEmailHtml,
  getActiveDigestAdBanners,
  plainTextLinesForAdBanners
} = require('../services/weeklyDigestEmail');
const { createToken } = require('../services/digestPreferences');
const {
  createWeeklyDigestOpenToken,
  weeklyDigestOpenPixelUrl
} = require('../services/emailOpenTracking');
const { getApprovedTrendSummariesLast7Days } = require('../services/weeklyDigestEmail');
const {
  buildUserBriefDigestEmail,
  getBriefDigestWeekKeyPT
} = require('../services/weeklyBriefDigest');
const { persistBriefDigestItems } = require('../services/briefDigestPersistence');
const { evaluateBriefForBrand } = require('../services/briefDigestEval');
const { logWeeklyDigestSend } = require('../services/weeklyDigestSendLog');

/**
 * Get weekly digest summary (last 7 days) for email - lightweight query
 */
async function getWeeklyDigestSummary() {
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  startDate.setHours(0, 0, 0, 0);

  const query = `
    SELECT 
      t.id, t.trend_name, t.status, t.created_at,
      COUNT(DISTINCT vt.video_id) as saved_count,
      COALESCE(SUM(
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          l.apify_views,
          0
        )
      ), 0) as total_views
    FROM t_trend_spotter_templates t
    LEFT JOIN t_video_trends vt ON t.id = vt.trend_id
    LEFT JOIN t_trend_spotter_library l ON vt.video_id = l.id
    WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
    GROUP BY t.id, t.trend_name, t.status, t.created_at
    ORDER BY t.created_at DESC
  `;
  const result = await pool.query(query, [startDate, endDate]);
  const trends = result.rows.map(r => ({
    id: r.id,
    trend_name: r.trend_name,
    status: r.status,
    created_at: r.created_at,
    saved_count: parseInt(r.saved_count) || 0,
    total_views: parseInt(r.total_views) || 0
  }));
  const total_trends = trends.length;
  const total_videos = trends.reduce((s, t) => s + t.saved_count, 0);
  const total_views = trends.reduce((s, t) => s + t.total_views, 0);
  const formatNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
  return {
    period_start: startDate.toISOString(),
    period_end: endDate.toISOString(),
    total_trends,
    total_videos,
    total_views,
    total_views_formatted: formatNum(total_views),
    trends
  };
}


/**
 * Helper function to check if a user is admin
 */
async function isAdminUser(req) {
  try {
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return false;
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    return user && user.email && user.email.toLowerCase() === 'info@showstop.ai';
  } catch (error) {
    console.error('Error checking admin status:', error);
    return false;
  }
}

/**
 * GET /api/admin/dashboard
 * Get admin dashboard statistics for different time periods
 */
router.get('/dashboard', async (req, res) => {
  try {
    // Check if user is admin
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin only.'
      });
    }

    const { period = '7' } = req.query; // Default to 7 days
    const days = parseInt(period);

    if (isNaN(days) || days < 1) {
      return res.status(400).json({
        success: false,
        error: 'Invalid period. Must be a positive number of days.'
      });
    }

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    // Test accounts to exclude from statistics
    const testAccounts = [
      ...(process.env.TEST_ACCOUNT_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      'anonymous'
    ];

    // Query: New users (users created in the period, excluding test accounts)
    const newUsersQuery = `
      SELECT COUNT(*) as count
      FROM users
      WHERE created_at >= $1
      AND LOWER(email) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      AND LOWER(email) NOT LIKE 'batigoal%'
    `;

    // Query: Active users (users who have logged in or had activity in the period, excluding test accounts)
    // Active = users with sessions that had activity in the period
    const activeUsersQuery = `
      SELECT COUNT(DISTINCT u.id) as count
      FROM users u
      WHERE LOWER(u.email) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      AND LOWER(u.email) NOT LIKE 'batigoal%'
      AND (
        EXISTS (
          SELECT 1
          FROM user_sessions s
          WHERE s.user_id = u.id
          AND s.last_active_at >= $1
        )
        OR EXISTS (
          SELECT 1
          FROM t_trend_spotter_library l
          WHERE LOWER(l.user_id) = LOWER(u.email)
          AND l.created_at >= $1
          AND LOWER(l.user_id) NOT LIKE 'batigoal%'
        )
        OR EXISTS (
          SELECT 1
          FROM t_content_board_briefs b
          WHERE LOWER(b.user_id) = LOWER(u.email)
          AND b.created_at >= $1
          AND LOWER(b.user_id) NOT LIKE 'batigoal%'
        )
      )
    `;

    // Query: Videos added (videos in t_trend_spotter_library created in the period, excluding test accounts)
    const videosAddedQuery = `
      SELECT COUNT(*) as count
      FROM t_trend_spotter_library
      WHERE created_at >= $1
      AND LOWER(user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      AND LOWER(user_id) NOT LIKE 'batigoal%'
    `;

    // Query: Briefs created (briefs in t_content_board_briefs created in the period, excluding test accounts)
    const briefsCreatedQuery = `
      SELECT COUNT(*) as count
      FROM t_content_board_briefs
      WHERE created_at >= $1
      AND LOWER(user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      AND LOWER(user_id) NOT LIKE 'batigoal%'
    `;

    // Query: Collaborators added (collaborators in t_brief_collaborators created in the period, excluding test accounts)
    // Exclude collaborators where the user_id is a test account
    const collaboratorsAddedQuery = `
      SELECT COUNT(*) as count
      FROM t_brief_collaborators
      WHERE created_at >= $1
      AND LOWER(user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      AND LOWER(user_id) NOT LIKE 'batigoal%'
    `;

    // Prepare query parameters (startDate + test accounts)
    const queryParams = [startDate, ...testAccounts.map(email => email.toLowerCase())];

    // Execute all queries in parallel
    const [
      newUsersResult,
      activeUsersResult,
      videosAddedResult,
      briefsCreatedResult,
      collaboratorsAddedResult
    ] = await Promise.all([
      pool.query(newUsersQuery, queryParams),
      pool.query(activeUsersQuery, queryParams),
      pool.query(videosAddedQuery, queryParams),
      pool.query(briefsCreatedQuery, queryParams),
      pool.query(collaboratorsAddedQuery, queryParams)
    ]);

    const stats = {
      period: days,
      periodLabel: days === 7 ? 'Last 7 Days' : days === 30 ? 'Last 30 Days' : `Last ${days} Days`,
      newUsers: parseInt(newUsersResult.rows[0].count) || 0,
      activeUsers: parseInt(activeUsersResult.rows[0].count) || 0,
      videosAdded: parseInt(videosAddedResult.rows[0].count) || 0,
      briefsCreated: parseInt(briefsCreatedResult.rows[0].count) || 0,
      collaboratorsAdded: parseInt(collaboratorsAddedResult.rows[0].count) || 0
    };

    return res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Error fetching admin dashboard stats:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch dashboard statistics',
      message: error.message
    });
  }
});

/**
 * GET /api/admin/activity-logs
 * Get detailed user activity logs for the admin dashboard
 */
router.get('/activity-logs', async (req, res) => {
  try {
    // Check if user is admin
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin only.'
      });
    }

    const { period = '7', limit = 100 } = req.query;
    const days = parseInt(period);
    const logLimit = parseInt(limit);

    if (isNaN(days) || days < 1) {
      return res.status(400).json({
        success: false,
        error: 'Invalid period. Must be a positive number of days.'
      });
    }

    if (isNaN(logLimit) || logLimit < 1 || logLimit > 500) {
      return res.status(400).json({
        success: false,
        error: 'Invalid limit. Must be between 1 and 500.'
      });
    }

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    // Test accounts to exclude
    const testAccounts = [
      ...(process.env.TEST_ACCOUNT_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      'anonymous'
    ];

    // Query to get all user activities combined
    const activityLogsQuery = `
      WITH user_creations AS (
        SELECT 
          u.email as user_email,
          u.name as user_name,
          u.created_at as activity_time,
          'user_created' as activity_type,
          'User account created' as activity_description,
          NULL::text as related_id,
          NULL::jsonb as related_data
        FROM users u
        WHERE u.created_at >= $1
        AND LOWER(u.email) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
        AND LOWER(u.email) NOT LIKE 'batigoal%'
      ),
      user_sessions AS (
        SELECT DISTINCT ON (u.id, DATE(s.last_active_at))
          u.email as user_email,
          u.name as user_name,
          s.last_active_at as activity_time,
          'user_login' as activity_type,
          'User logged in' as activity_description,
          NULL::text as related_id,
          NULL::jsonb as related_data
        FROM user_sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.last_active_at >= $1
        AND LOWER(u.email) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
        AND LOWER(u.email) NOT LIKE 'batigoal%'
        ORDER BY u.id, DATE(s.last_active_at), s.last_active_at DESC
      ),
      videos_added AS (
        SELECT 
          l.user_id as user_email,
          NULL::text as user_name,
          l.created_at as activity_time,
          'video_added' as activity_type,
          'Video added to library' as activity_description,
          l.id::text as related_id,
          jsonb_build_object(
            'platform', l.platform,
            'source_url', l.source_url
          ) as related_data
        FROM t_trend_spotter_library l
        WHERE l.created_at >= $1
        AND LOWER(l.user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
        AND LOWER(l.user_id) NOT LIKE 'batigoal%'
      ),
      briefs_created AS (
        SELECT 
          b.user_id as user_email,
          NULL::text as user_name,
          b.created_at as activity_time,
          CASE 
            WHEN b.status = 'ideas' THEN 'idea_created'
            ELSE 'brief_created'
          END as activity_type,
          CASE 
            WHEN b.status = 'ideas' THEN 'Idea created'
            ELSE 'Content brief created'
          END as activity_description,
          b.id::text as related_id,
          jsonb_build_object(
            'angle', b.angle,
            'status', b.status,
            'shots', b.shots,
            'caption', b.caption,
            'notes', b.notes
          ) as related_data
        FROM t_content_board_briefs b
        WHERE b.created_at >= $1
        AND LOWER(b.user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
        AND LOWER(b.user_id) NOT LIKE 'batigoal%'
      ),
      collaborators_added AS (
        SELECT 
          c.user_id as user_email,
          NULL::text as user_name,
          c.created_at as activity_time,
          'collaborator_added' as activity_type,
          'Collaborator added to brief' as activity_description,
          c.brief_id::text as related_id,
          jsonb_build_object(
            'permission', c.permission
          ) as related_data
        FROM t_brief_collaborators c
        WHERE c.created_at >= $1
        AND LOWER(c.user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
        AND LOWER(c.user_id) NOT LIKE 'batigoal%'
      )
      SELECT * FROM user_creations
      UNION ALL
      SELECT * FROM user_sessions
      UNION ALL
      SELECT * FROM videos_added
      UNION ALL
      SELECT * FROM briefs_created
      UNION ALL
      SELECT * FROM collaborators_added
      ORDER BY activity_time DESC
      LIMIT $${testAccounts.length + 2}
    `;

    const queryParams = [startDate, ...testAccounts.map(email => email.toLowerCase()), logLimit];
    const result = await pool.query(activityLogsQuery, queryParams);

    // Enrich with user names where missing
    const logs = await Promise.all(result.rows.map(async (row) => {
      if (!row.user_name) {
        const userResult = await pool.query(
          'SELECT name FROM users WHERE LOWER(email) = LOWER($1)',
          [row.user_email]
        );
        if (userResult.rows.length > 0) {
          row.user_name = userResult.rows[0].name || row.user_email.split('@')[0];
        } else {
          row.user_name = row.user_email.split('@')[0];
        }
      }
      return row;
    }));

    return res.json({
      success: true,
      logs,
      count: logs.length
    });
  } catch (error) {
    console.error('Error fetching activity logs:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch activity logs',
      message: error.message
    });
  }
});

/**
 * GET /api/admin/feedback
 * Get all user feedback for admin dashboard
 */
router.get('/feedback', async (req, res) => {
  try {
    // Check if user is admin
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin only.'
      });
    }

    const { limit = 100, offset = 0 } = req.query;
    const limitNum = parseInt(limit);
    const offsetNum = parseInt(offset);

    // Get all feedback ordered by most recent
    const feedbackQuery = `
      SELECT 
        id,
        user_id,
        user_email,
        overall_rating,
        favorite_features,
        top_asks,
        created_at
      FROM t_user_feedback
      ORDER BY created_at DESC
      LIMIT $1 OFFSET $2
    `;

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM t_user_feedback
    `;

    const [feedbackResult, countResult] = await Promise.all([
      pool.query(feedbackQuery, [limitNum, offsetNum]),
      pool.query(countQuery)
    ]);

    return res.json({
      success: true,
      feedback: feedbackResult.rows,
      total: parseInt(countResult.rows[0].total) || 0,
      limit: limitNum,
      offset: offsetNum
    });
  } catch (error) {
    console.error('Error fetching feedback:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch feedback',
      message: error.message
    });
  }
});

/**
 * GET /api/admin/active-users-chart
 * Get daily/weekly active user data for line chart
 */
router.get('/active-users-chart', async (req, res) => {
  try {
    // Check if user is admin
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin only.'
      });
    }

    const { period = '30', granularity = 'daily' } = req.query; // daily or weekly
    const days = parseInt(period);
    const isWeekly = granularity === 'weekly';

    if (isNaN(days) || days < 1) {
      return res.status(400).json({
        success: false,
        error: 'Invalid period. Must be a positive number of days.'
      });
    }

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    // Test accounts to exclude
    const testAccounts = [
      ...(process.env.TEST_ACCOUNT_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      'anonymous'
    ];

    // Query to get active users grouped by day or week
    // First, get all unique user activities by date
    const activeUsersChartQuery = `
      WITH date_series AS (
        SELECT generate_series(
          $1::date,
          CURRENT_DATE,
          ${isWeekly ? "'1 week'::interval" : "'1 day'::interval"}
        )::date AS date
      ),
      session_activities AS (
        SELECT DISTINCT
          u.id AS user_id,
          ${isWeekly ? "DATE_TRUNC('week', DATE(s.last_active_at))::date" : "DATE(s.last_active_at)"} AS activity_date
        FROM user_sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.last_active_at >= $1
        AND LOWER(u.email) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      ),
      library_activities AS (
        SELECT DISTINCT
          u.id AS user_id,
          ${isWeekly ? "DATE_TRUNC('week', DATE(l.created_at))::date" : "DATE(l.created_at)"} AS activity_date
        FROM t_trend_spotter_library l
        JOIN users u ON LOWER(u.email) = LOWER(l.user_id)
        WHERE l.created_at >= $1
        AND LOWER(l.user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      ),
      brief_activities AS (
        SELECT DISTINCT
          u.id AS user_id,
          ${isWeekly ? "DATE_TRUNC('week', DATE(b.created_at))::date" : "DATE(b.created_at)"} AS activity_date
        FROM t_content_board_briefs b
        JOIN users u ON LOWER(u.email) = LOWER(b.user_id)
        WHERE b.created_at >= $1
        AND LOWER(b.user_id) NOT IN (${testAccounts.map((_, i) => `$${i + 2}`).join(', ')})
      ),
      all_activities AS (
        SELECT user_id, activity_date FROM session_activities
        UNION
        SELECT user_id, activity_date FROM library_activities
        UNION
        SELECT user_id, activity_date FROM brief_activities
      )
      SELECT 
        ds.date AS date,
        COUNT(DISTINCT aa.user_id) AS active_users
      FROM date_series ds
      LEFT JOIN all_activities aa ON (
        ${isWeekly 
          ? "DATE_TRUNC('week', aa.activity_date)::date = DATE_TRUNC('week', ds.date)::date"
          : "aa.activity_date = ds.date"
        }
      )
      GROUP BY ds.date
      ORDER BY ds.date ASC
    `;

    const queryParams = [startDate, ...testAccounts.map(email => email.toLowerCase())];
    const result = await pool.query(activeUsersChartQuery, queryParams);

    const chartData = result.rows.map(row => ({
      date: row.date,
      activeUsers: parseInt(row.active_users) || 0,
      label: isWeekly 
        ? `Week of ${new Date(row.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
        : new Date(row.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    }));

    return res.json({
      success: true,
      data: chartData,
      granularity: granularity,
      period: days
    });
  } catch (error) {
    console.error('Error fetching active users chart data:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch active users chart data',
      message: error.message
    });
  }
});

const crmUsersSqlFull = `
  SELECT u.id, u.email, u.name, u.status, u.last_login_at, u.created_at,
         COALESCE(u.weekly_digest_subscribed, false) AS weekly_digest_subscribed,
         COALESCE(u.has_paid, false) AS has_paid,
         COALESCE(u.weekly_brief_digest_subscribed, true) AS weekly_brief_digest_subscribed,
         COALESCE(u.login_count, 0) AS login_count,
         b.brand_name,
         b.brand_description,
         b.target_audience,
         b.content_themes,
         b.updated_at AS brand_settings_updated_at,
         (
           u.status = 'active'
           AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
           AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0
           AND COALESCE(u.weekly_brief_digest_subscribed, true) = true
         ) AS brief_digest_eligible
  FROM users u
  LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
  ORDER BY u.created_at DESC NULLS LAST, u.id DESC
`;

const crmUsersSqlNoFridayCol = `
  SELECT u.id, u.email, u.name, u.status, u.last_login_at, u.created_at,
         COALESCE(u.weekly_digest_subscribed, false) AS weekly_digest_subscribed,
         COALESCE(u.has_paid, false) AS has_paid,
         true AS weekly_brief_digest_subscribed,
         COALESCE(u.login_count, 0) AS login_count,
         b.brand_name,
         b.brand_description,
         b.target_audience,
         b.content_themes,
         b.updated_at AS brand_settings_updated_at,
         (
           u.status = 'active'
           AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
           AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0
         ) AS brief_digest_eligible
  FROM users u
  LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
  ORDER BY u.created_at DESC NULLS LAST, u.id DESC
`;

/**
 * GET /api/admin/crm/users
 * List all users (admin only) — includes brand settings + brief_digest_eligible for Friday test send
 */
router.get('/crm/users', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const stripLoginCount = (sql) =>
      sql.replace('COALESCE(u.login_count, 0) AS login_count', '0 AS login_count');
    const attempts = [
      crmUsersSqlFull,
      crmUsersSqlNoFridayCol,
      stripLoginCount(crmUsersSqlFull),
      stripLoginCount(crmUsersSqlNoFridayCol)
    ];
    let result;
    let lastErr;
    for (const sql of attempts) {
      try {
        result = await pool.query(sql);
        lastErr = null;
        break;
      } catch (err) {
        if (err && err.code === '42703') {
          lastErr = err;
        } else {
          throw err;
        }
      }
    }
    if (!result) throw lastErr;
    return res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('Error fetching CRM users:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch users', message: error.message });
  }
});

/**
 * GET /api/admin/crm/stats
 * Total subscribers (weekly_digest_subscribed to match table), total paying (has_paid), total users.
 * By month/week: use created_at as "subscribe" time for weekly/monthly increase.
 */
router.get('/crm/stats', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const totalResult = await pool.query(`
      SELECT
        COUNT(*) AS total_users,
        COUNT(*) FILTER (WHERE COALESCE(weekly_digest_subscribed, false) = true) AS total_subscribers,
        COUNT(*) FILTER (WHERE has_paid = true) AS total_paying
      FROM users
    `);
    const total = totalResult.rows[0];
    const totalUsers = parseInt(total.total_users) || 0;
    const totalSubscribers = parseInt(total.total_subscribers) || 0;
    const totalPaying = parseInt(total.total_paying) || 0;

    const byMonthResult = await pool.query(`
      SELECT
        DATE_TRUNC('month', created_at)::date AS month_start,
        COUNT(*) AS new_users,
        COUNT(*) FILTER (WHERE COALESCE(weekly_digest_subscribed, false) = true) AS subscribers_in_month
      FROM users
      WHERE created_at >= CURRENT_DATE - INTERVAL '12 months'
      GROUP BY DATE_TRUNC('month', created_at)
      ORDER BY month_start DESC
      LIMIT 12
    `);
    const byMonth = byMonthResult.rows.map(r => ({
      month: r.month_start,
      label: new Date(r.month_start).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      newUsers: parseInt(r.new_users) || 0,
      subscribers: parseInt(r.subscribers_in_month) || 0
    }));

    const byWeekResult = await pool.query(`
      SELECT
        DATE_TRUNC('week', created_at)::date AS week_start,
        COUNT(*) AS new_users,
        COUNT(*) FILTER (WHERE COALESCE(weekly_digest_subscribed, false) = true) AS subscribers_in_week
      FROM users
      WHERE created_at >= CURRENT_DATE - INTERVAL '12 weeks'
      GROUP BY DATE_TRUNC('week', created_at)
      ORDER BY week_start DESC
      LIMIT 12
    `);
    const byWeek = byWeekResult.rows.map(r => ({
      week: r.week_start,
      label: `Week of ${new Date(r.week_start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
      newUsers: parseInt(r.new_users) || 0,
      subscribers: parseInt(r.subscribers_in_week) || 0
    }));

    return res.json({
      success: true,
      totalUsers,
      totalSubscribers,
      totalPaying,
      byMonth,
      byWeek
    });
  } catch (error) {
    console.error('Error fetching CRM stats:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch CRM stats', message: error.message });
  }
});

/**
 * GET /api/admin/crm/trend-pro-chat-waitlist
 * Interest list from Trend Spotter trend detail paywall ("Upgrade to unlock" → waitlist).
 */
router.get('/crm/trend-pro-chat-waitlist', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const [countResult, listResult] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS c FROM t_trend_pro_chat_waitlist'),
      pool.query(`
        SELECT id, email, user_id, feature_key, created_at
        FROM t_trend_pro_chat_waitlist
        ORDER BY created_at DESC
        LIMIT 5000
      `)
    ]);
    const total = parseInt(countResult.rows[0]?.c, 10) || 0;
    return res.json({
      success: true,
      entries: listResult.rows,
      total,
      returned: listResult.rows.length
    });
  } catch (error) {
    if (error.code === '42P01') {
      return res.json({
        success: true,
        entries: [],
        total: 0,
        returned: 0,
        note: 'Table t_trend_pro_chat_waitlist is not created yet. Run scripts/migrations/add-trend-pro-chat-waitlist.sql.'
      });
    }
    console.error('Error fetching trend pro chat waitlist:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch waitlist',
      message: error.message
    });
  }
});

/**
 * GET /api/admin/crm/weekly-digest-periods
 * Distinct digest content periods (from send log + open log) for CRM dropdown.
 */
router.get('/crm/weekly-digest-periods', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const r = await pool.query(`
      SELECT DISTINCT period_start, period_end
      FROM (
        SELECT period_start, period_end FROM t_weekly_digest_sends
        UNION
        SELECT period_start, period_end FROM t_weekly_digest_email_opens
      ) p
      ORDER BY period_start DESC, period_end DESC
      LIMIT 24
    `);
    const ymd = (v) => {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      const s = String(v);
      return s.length >= 10 ? s.slice(0, 10) : s;
    };
    const md = (ymdStr) => ymdStr.slice(5, 10);
    const periods = r.rows.map((x) => {
      const ps = ymd(x.period_start);
      const pe = ymd(x.period_end);
      return {
        periodStart: ps,
        periodEnd: pe,
        label: `${md(ps)}–${md(pe)}`
      };
    });
    return res.json({ success: true, periods });
  } catch (error) {
    if (error && error.code === '42P01') {
      return res.json({ success: true, periods: [] });
    }
    console.error('weekly-digest-periods:', error);
    return res.status(500).json({ success: false, error: 'Failed to load periods', message: error.message });
  }
});

/**
 * GET /api/admin/crm/weekly-digest-metrics?periodStart=YYYY-MM-DD&periodEnd=YYYY-MM-DD
 * Aggregate + per-user Sunday digest sends vs opens for that digest period.
 */
router.get('/crm/weekly-digest-metrics', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const ps = req.query.periodStart != null ? String(req.query.periodStart).trim().slice(0, 10) : '';
    const pe = req.query.periodEnd != null ? String(req.query.periodEnd).trim().slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ps) || !/^\d{4}-\d{2}-\d{2}$/.test(pe)) {
      return res.status(400).json({
        success: false,
        error: 'Query periodStart and periodEnd are required (YYYY-MM-DD).'
      });
    }

    const sendsAgg = await pool.query(
      `SELECT
         COALESCE(SUM(send_count), 0)::bigint AS total_sends,
         COUNT(*)::int AS recipients_with_send_row
       FROM t_weekly_digest_sends
       WHERE period_start = $1::date AND period_end = $2::date`,
      [ps, pe]
    );
    const opensAgg = await pool.query(
      `SELECT
         COALESCE(SUM(open_count), 0)::bigint AS total_pixel_loads,
         COUNT(*)::int AS unique_openers
       FROM t_weekly_digest_email_opens
       WHERE period_start = $1::date AND period_end = $2::date`,
      [ps, pe]
    );

    const sendRows = await pool.query(
      `SELECT user_id, send_count FROM t_weekly_digest_sends
       WHERE period_start = $1::date AND period_end = $2::date`,
      [ps, pe]
    );
    const openRows = await pool.query(
      `SELECT user_id, open_count FROM t_weekly_digest_email_opens
       WHERE period_start = $1::date AND period_end = $2::date`,
      [ps, pe]
    );

    const byUser = {};
    for (const row of sendRows.rows) {
      const id = String(row.user_id);
      byUser[id] = { sent: parseInt(row.send_count, 10) || 0, opens: 0 };
    }
    for (const row of openRows.rows) {
      const id = String(row.user_id);
      if (!byUser[id]) byUser[id] = { sent: 0, opens: 0 };
      byUser[id].opens = parseInt(row.open_count, 10) || 0;
    }

    const totalSends = parseInt(sendsAgg.rows[0].total_sends, 10) || 0;
    const uniqueOpeners = parseInt(opensAgg.rows[0].unique_openers, 10) || 0;
    const totalPixelLoads = parseInt(opensAgg.rows[0].total_pixel_loads, 10) || 0;
    const openRate =
      totalSends > 0 ? Math.round((uniqueOpeners / totalSends) * 1000) / 1000 : null;

    return res.json({
      success: true,
      periodStart: ps,
      periodEnd: pe,
      summary: {
        totalSends,
        recipientsWithSendRow: parseInt(sendsAgg.rows[0].recipients_with_send_row, 10) || 0,
        uniqueOpeners,
        totalPixelLoads,
        openRate
      },
      byUser
    });
  } catch (error) {
    if (error && error.code === '42P01') {
      return res.json({
        success: true,
        periodStart: req.query.periodStart,
        periodEnd: req.query.periodEnd,
        summary: {
          totalSends: 0,
          recipientsWithSendRow: 0,
          uniqueOpeners: 0,
          totalPixelLoads: 0,
          openRate: null
        },
        byUser: {}
      });
    }
    console.error('weekly-digest-metrics:', error);
    return res.status(500).json({ success: false, error: 'Failed to load metrics', message: error.message });
  }
});

function isValidEmailForCrm(email) {
  const s = String(email || '').trim();
  if (s.length < 3 || s.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function parseBriefShotsJson(val) {
  if (Array.isArray(val)) return val.map((x) => String(x));
  if (typeof val === 'string') {
    try {
      const j = JSON.parse(val);
      return Array.isArray(j) ? j.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * PATCH /api/admin/crm/users/:id
 * Update user (admin only). Body: { name?: string, email?: string }
 */
router.patch('/crm/users/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const userId = parseInt(req.params.id, 10);
    if (isNaN(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user id.' });
    }
    const { name, email } = req.body;

    const existing = await client.query('SELECT id, email, name FROM users WHERE id = $1', [userId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    const prev = existing.rows[0];
    let newEmailNorm = null;
    if (email !== undefined && email !== null && String(email).trim() !== '') {
      newEmailNorm = String(email).trim().toLowerCase();
      if (!isValidEmailForCrm(newEmailNorm)) {
        return res.status(400).json({ success: false, error: 'Invalid email address.' });
      }
      if (newEmailNorm !== String(prev.email || '').toLowerCase()) {
        const dup = await client.query(
          'SELECT id FROM users WHERE LOWER(TRIM(email)) = $1 AND id <> $2 LIMIT 1',
          [newEmailNorm, userId]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ success: false, error: 'Another user already has this email.' });
        }
      }
    }

    const willUpdateName = name !== undefined;
    const willUpdateEmail =
      Boolean(newEmailNorm) && newEmailNorm !== String(prev.email || '').toLowerCase();
    if (!willUpdateName && !willUpdateEmail) {
      return res.json({ success: true, user: prev });
    }

    await client.query('BEGIN');
    if (willUpdateName) {
      const value = name == null || name === '' ? null : String(name).trim();
      await client.query('UPDATE users SET name = $1 WHERE id = $2', [value, userId]);
    }
    if (willUpdateEmail) {
      const oldEmail = String(prev.email || '').trim();
      await client.query('UPDATE users SET email = $1 WHERE id = $2', [newEmailNorm, userId]);
      await client.query(
        `UPDATE t_brand_settings SET user_id = $1, updated_at = NOW()
         WHERE user_id = $2 OR user_id = $3::text`,
        [newEmailNorm, oldEmail, userId]
      );
    }
    await client.query('COMMIT');

    const row = await pool.query('SELECT id, email, name FROM users WHERE id = $1', [userId]);
    return res.json({ success: true, user: row.rows[0] });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    if (error && error.code === '23505') {
      return res.status(409).json({ success: false, error: 'Email already in use.' });
    }
    console.error('Error updating CRM user:', error);
    return res.status(500).json({ success: false, error: 'Failed to update user', message: error.message });
  } finally {
    client.release();
  }
});

function validateDigestAdBannerRow(b, index) {
  const n = index + 1;
  if (!b || typeof b !== 'object') return `Banner ${n}: invalid object`;
  const img = typeof b.image_url === 'string' ? b.image_url.trim() : '';
  const tgt = typeof b.target_url === 'string' ? b.target_url.trim() : '';
  if (!img) return `Banner ${n}: image_url is required`;
  if (!/^https:\/\//i.test(img)) return `Banner ${n}: image_url must start with https://`;
  if (!tgt) return `Banner ${n}: target_url is required`;
  if (!/^https:\/\//i.test(tgt)) return `Banner ${n}: target_url must start with https://`;
  const desc = b.description != null ? String(b.description) : '';
  if (desc.length > 280) return `Banner ${n}: description must be at most 280 characters`;
  return null;
}

/**
 * GET /api/admin/digest-ads
 * List weekly digest partner banners (admin).
 */
router.get('/digest-ads', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    try {
      let r;
      try {
        r = await pool.query(
          `SELECT id, partner_name, COALESCE(description, '') AS description, image_url, target_url, enabled, sort_order, created_at, updated_at
           FROM t_weekly_digest_ad_banners
           ORDER BY sort_order ASC, id ASC`
        );
      } catch (e2) {
        if (e2.code === '42703') {
          r = await pool.query(
            `SELECT id, partner_name, image_url, target_url, enabled, sort_order, created_at, updated_at
             FROM t_weekly_digest_ad_banners
             ORDER BY sort_order ASC, id ASC`
          );
          r.rows = r.rows.map((row) => ({ ...row, description: '' }));
        } else {
          throw e2;
        }
      }
      return res.json({ success: true, banners: r.rows });
    } catch (e) {
      if (e.code === '42P01') {
        return res.json({
          success: true,
          banners: [],
          tableMissing: true,
          message: 'Run scripts/add-weekly-digest-ad-banners.sql to enable digest ads.'
        });
      }
      throw e;
    }
  } catch (error) {
    console.error('Error listing digest ads:', error);
    return res.status(500).json({ success: false, error: 'Failed to list digest ads', message: error.message });
  }
});

/**
 * PUT /api/admin/digest-ads
 * Replace all digest banners. Body: { banners: [{ partner_name, description?, image_url, target_url, enabled? }] }
 */
router.put('/digest-ads', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const { banners } = req.body;
    if (!Array.isArray(banners)) {
      return res.status(400).json({ success: false, error: 'Body must include banners: []' });
    }
    if (banners.length > 20) {
      return res.status(400).json({ success: false, error: 'Maximum 20 banners allowed.' });
    }
    for (let i = 0; i < banners.length; i++) {
      const err = validateDigestAdBannerRow(banners[i], i);
      if (err) {
        return res.status(400).json({ success: false, error: err });
      }
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM t_weekly_digest_ad_banners');
      for (let i = 0; i < banners.length; i++) {
        const b = banners[i];
        const desc =
          b.description != null ? String(b.description).slice(0, 280) : '';
        await client.query(
          `INSERT INTO t_weekly_digest_ad_banners (partner_name, description, image_url, target_url, enabled, sort_order, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            b.partner_name != null ? String(b.partner_name).slice(0, 255) : '',
            desc,
            String(b.image_url).trim(),
            String(b.target_url).trim(),
            b.enabled !== false,
            i
          ]
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      if (e.code === '42P01') {
        return res.status(503).json({
          success: false,
          error: 'Database table missing. Run scripts/add-weekly-digest-ad-banners.sql'
        });
      }
      if (e.code === '42703') {
        return res.status(503).json({
          success: false,
          error: 'Run scripts/add-digest-ad-banner-description.sql to add the description column.'
        });
      }
      throw e;
    } finally {
      client.release();
    }

    let r;
    try {
      r = await pool.query(
        `SELECT id, partner_name, COALESCE(description, '') AS description, image_url, target_url, enabled, sort_order, created_at, updated_at
         FROM t_weekly_digest_ad_banners
         ORDER BY sort_order ASC, id ASC`
      );
    } catch (e2) {
      if (e2.code === '42703') {
        r = await pool.query(
          `SELECT id, partner_name, image_url, target_url, enabled, sort_order, created_at, updated_at
           FROM t_weekly_digest_ad_banners
           ORDER BY sort_order ASC, id ASC`
        );
        r.rows = r.rows.map((row) => ({ ...row, description: '' }));
      } else {
        throw e2;
      }
    }
    return res.json({ success: true, banners: r.rows });
  } catch (error) {
    console.error('Error saving digest ads:', error);
    return res.status(500).json({ success: false, error: 'Failed to save digest ads', message: error.message });
  }
});

/**
 * PATCH /api/admin/crm/users/:id/subscription
 * Set weekly digest subscription for a user. Body: { subscribed: true|false }
 */
router.patch('/crm/users/:id/subscription', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const userId = parseInt(req.params.id, 10);
    if (isNaN(userId)) {
      return res.status(400).json({ success: false, error: 'Invalid user id.' });
    }
    const { subscribed } = req.body;
    if (typeof subscribed !== 'boolean') {
      return res.status(400).json({ success: false, error: 'Body must include subscribed: true or false.' });
    }
    await pool.query(
      'UPDATE users SET weekly_digest_subscribed = $1 WHERE id = $2',
      [subscribed, userId]
    );
    return res.json({ success: true, subscribed });
  } catch (error) {
    console.error('Error updating subscription:', error);
    return res.status(500).json({ success: false, error: 'Failed to update subscription', message: error.message });
  }
});

/**
 * POST /api/admin/crm/users
 * Add or get user by email (admin only). Body: { name, email }. Optionally trigger digest: { sendDigest: true }
 */
router.post('/crm/users', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const { name, email, sendDigest } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ success: false, error: 'Email is required.' });
    }
    const emailNorm = email.trim().toLowerCase();
    let result = await pool.query('SELECT id, email, name FROM users WHERE LOWER(email) = $1', [emailNorm]);
    let user;
    if (result.rows.length > 0) {
      user = result.rows[0];
      if (name != null && name !== user.name) {
        await pool.query('UPDATE users SET name = $1 WHERE id = $2', [name.trim(), user.id]);
        user.name = name.trim();
      }
    } else {
      result = await pool.query(
        `INSERT INTO users (email, name, status, weekly_digest_subscribed) VALUES ($1, $2, 'active', true) RETURNING id, email, name`,
        [emailNorm, (name && name.trim()) || null]
      );
      user = result.rows[0];
    }
    if (sendDigest) {
      try {
        const digest = await getFullDigestForEmail(pool);
        const adBanners = await getActiveDigestAdBanners(pool);
        const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
        const displayName = (user.name && user.name.trim()) ? user.name.trim() : user.email;
        const token = createToken(user.id);
        const unsubscribeUrl = `${appUrl}/digest-preferences?action=unsubscribe&token=${encodeURIComponent(token)}`;
        const openToken = createWeeklyDigestOpenToken(user.id, digest.period_start, digest.period_end);
        const openTrackingPixelUrl = weeklyDigestOpenPixelUrl(appUrl, openToken);
        const html = buildDigestEmailHtml(digest, displayName, appUrl, {
          unsubscribeUrl,
          adBanners,
          openTrackingPixelUrl
        });
        const digestLink = `${appUrl}/trend-spotter?view=trends&from=${digest.period_start.slice(0, 10)}&to=${digest.period_end.slice(0, 10)}`;
        const textBody =
          `Weekly Trend Digest: ${digest.total_trends} trends, ${digest.total_videos} videos. View trends in app: ${digestLink}` +
          plainTextLinesForAdBanners(adBanners);
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: parseInt(process.env.SMTP_PORT || '587'),
          secure: process.env.SMTP_SECURE === 'true',
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        });
        await transporter.sendMail({
          from: `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
          to: user.email,
          subject: 'Weekly Trend Digest (ShowStop AI)',
          text: textBody,
          html
        });
        await logWeeklyDigestSend(pool, {
          userId: user.id,
          periodStartIso: digest.period_start,
          periodEndIso: digest.period_end
        });
      } catch (e) {
        console.error('Error sending digest email:', e);
        return res.json({ success: true, user, digestSent: false, error: e.message });
      }
    }
    return res.json({ success: true, user, digestSent: !!sendDigest });
  } catch (error) {
    console.error('Error in CRM add user:', error);
    return res.status(500).json({ success: false, error: 'Failed to add user', message: error.message });
  }
});

function escapeHtml(s) {
  if (s == null) return '';
  const str = String(s);
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * POST /api/admin/crm/send-digest
 * Send last 7 days trend digest email to a user. Body: { email }
 */
router.post('/crm/send-digest', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ success: false, error: 'Email is required.' });
    }
    const emailNorm = email.trim().toLowerCase();
    const userResult = await pool.query('SELECT id, email, name FROM users WHERE LOWER(email) = $1', [emailNorm]);
    const user = userResult.rows[0] || null;
    const digest = await getFullDigestForEmail(pool);
    const adBanners = await getActiveDigestAdBanners(pool);
    const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
    const displayName = (user && user.name && user.name.trim()) ? user.name.trim() : emailNorm;
    const token = user ? createToken(user.id) : null;
    const unsubscribeUrl = token ? `${appUrl}/digest-preferences?action=unsubscribe&token=${encodeURIComponent(token)}` : null;
    const openOpts = { adBanners };
    if (unsubscribeUrl) openOpts.unsubscribeUrl = unsubscribeUrl;
    if (user) {
      const openToken = createWeeklyDigestOpenToken(user.id, digest.period_start, digest.period_end);
      openOpts.openTrackingPixelUrl = weeklyDigestOpenPixelUrl(appUrl, openToken);
    }
    const html = buildDigestEmailHtml(digest, displayName, appUrl, openOpts);
    const digestLink = `${appUrl}/trend-spotter?view=trends&from=${digest.period_start.slice(0, 10)}&to=${digest.period_end.slice(0, 10)}`;
    const textBody =
      `Weekly Trend Digest: ${digest.total_trends} trends, ${digest.total_videos} videos. View trends in app: ${digestLink}` +
      plainTextLinesForAdBanners(adBanners);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
    await transporter.sendMail({
      from: `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
      to: emailNorm,
      subject: 'Weekly Trend Digest (ShowStop AI)',
      text: textBody,
      html
    });
    if (user) {
      await logWeeklyDigestSend(pool, {
        userId: user.id,
        periodStartIso: digest.period_start,
        periodEndIso: digest.period_end
      });
    }
    return res.json({ success: true, message: 'Digest email sent.', digestSent: true });
  } catch (error) {
    console.error('Error sending digest:', error);
    return res.status(500).json({ success: false, error: 'Failed to send digest', message: error.message });
  }
});

/**
 * POST /api/admin/crm/send-brief-digest
 * Send Friday personalized brief digest (test) to one user — same pipeline as cron; does not write t_weekly_brief_digest_sends.
 * Body: { email }
 */
router.post('/crm/send-brief-digest', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ success: false, error: 'Email is required.' });
    }
    const emailNorm = email.trim().toLowerCase();

    const userSqlWithFriday = `
      SELECT u.id, u.email, u.name,
        b.brand_name, b.brand_description, b.target_audience, b.content_themes,
        COALESCE(u.weekly_brief_digest_subscribed, true) AS wbd_sub
      FROM users u
      INNER JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
      WHERE LOWER(u.email) = $1
        AND u.status = 'active'
        AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
        AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0
        AND COALESCE(u.weekly_brief_digest_subscribed, true) = true
    `;
    const userSqlNoFridayCol = `
      SELECT u.id, u.email, u.name,
        b.brand_name, b.brand_description, b.target_audience, b.content_themes,
        true AS wbd_sub
      FROM users u
      INNER JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
      WHERE LOWER(u.email) = $1
        AND u.status = 'active'
        AND LENGTH(TRIM(COALESCE(b.brand_name, ''))) > 0
        AND LENGTH(TRIM(COALESCE(b.brand_description, ''))) > 0
    `;

    let userResult;
    try {
      userResult = await pool.query(userSqlWithFriday, [emailNorm]);
    } catch (err) {
      if (err && err.code === '42703') {
        userResult = await pool.query(userSqlNoFridayCol, [emailNorm]);
      } else {
        throw err;
      }
    }

    const urow = userResult.rows[0];
    if (!urow) {
      return res.status(400).json({
        success: false,
        error:
          'User not eligible: need active account, brand name & description, and not opted out of Friday briefs.'
      });
    }
    if (urow.wbd_sub === false) {
      return res.status(400).json({
        success: false,
        error: 'User has opted out of Friday brief emails.'
      });
    }

    const summaries = await getApprovedTrendSummariesLast7Days(pool);
    if (!summaries.length) {
      return res.status(400).json({
        success: false,
        error: 'No approved trends in the last 7 days — nothing to send.'
      });
    }

    const appUrl = process.env.APP_URL || 'https://app.showstop.ai';
    const weekKey = getBriefDigestWeekKeyPT();
    const payload = await buildUserBriefDigestEmail({
      user: urow,
      summaries,
      weekKey,
      appUrl
    });
    if (!payload) {
      return res.status(500).json({
        success: false,
        error: 'Could not build brief digest (AI or content error).'
      });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
    await transporter.sendMail({
      from: `"${process.env.SMTP_FROM_NAME || 'ShowStop TrendSpotter'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
      to: emailNorm,
      subject: `Your weekly trend briefs — ${weekKey}`,
      text: payload.text,
      html: payload.html
    });

    if (payload.briefItems && payload.briefItems.length) {
      try {
        await persistBriefDigestItems(pool, {
          userId: urow.id,
          weekKey,
          briefItems: payload.briefItems
        });
      } catch (persistErr) {
        console.warn('[CRM] Brief line items persist failed:', persistErr.message);
      }
    }

    console.log(`[CRM] Friday brief digest sent to ${emailNorm} (admin test)`);
    return res.json({ success: true, message: 'Friday brief digest sent.' });
  } catch (error) {
    console.error('Error sending brief digest:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to send Friday brief digest',
      message: error.message
    });
  }
});

/**
 * GET /api/admin/brief-digest-reviews
 * Friday brief line items + email star ratings + LLM eval (admin).
 * Query: weekKey (optional), limit (default 400, max 800)
 */
router.get('/brief-digest-reviews', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const weekKey = req.query.weekKey != null && String(req.query.weekKey).trim()
      ? String(req.query.weekKey).trim()
      : null;
    let lim = parseInt(req.query.limit, 10);
    if (!Number.isFinite(lim) || lim < 1) lim = 400;
    if (lim > 800) lim = 800;

    const reviewsSqlFull = `
      SELECT i.id AS item_id, i.user_id, i.week_key, i.slot_index, i.trend_id, i.trend_name,
              i.trend_summary, i.brief_summary, i.angle, i.shots, i.caption, i.notes, i.created_at,
              u.email AS user_email, u.name AS user_name,
              b.brand_name, b.brand_description,
              f.rating AS feedback_rating, f.feedback_text,
              e.eval_score, e.eval_rationale, e.model AS eval_model, e.created_at AS eval_at
       FROM t_weekly_brief_digest_items i
       LEFT JOIN users u ON i.user_id = u.id::text
       LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
       LEFT JOIN t_brief_digest_feedback f
         ON f.user_id = i.user_id AND f.week_key = i.week_key AND f.slot_index = i.slot_index
       LEFT JOIN t_brief_digest_eval e
         ON e.user_id = i.user_id AND e.week_key = i.week_key AND e.slot_index = i.slot_index
       WHERE ($1::text IS NULL OR i.week_key = $1)
       ORDER BY i.week_key DESC NULLS LAST, u.email NULLS LAST, i.slot_index ASC
       LIMIT $2`;
    const reviewsSqlLegacy = `
      SELECT i.id AS item_id, i.user_id, i.week_key, i.slot_index, i.trend_id, i.trend_name,
              NULL::text AS trend_summary, NULL::text AS brief_summary,
              i.angle, i.shots, i.caption, i.notes, i.created_at,
              u.email AS user_email, u.name AS user_name,
              b.brand_name, b.brand_description,
              f.rating AS feedback_rating, f.feedback_text,
              e.eval_score, e.eval_rationale, e.model AS eval_model, e.created_at AS eval_at
       FROM t_weekly_brief_digest_items i
       LEFT JOIN users u ON i.user_id = u.id::text
       LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
       LEFT JOIN t_brief_digest_feedback f
         ON f.user_id = i.user_id AND f.week_key = i.week_key AND f.slot_index = i.slot_index
       LEFT JOIN t_brief_digest_eval e
         ON e.user_id = i.user_id AND e.week_key = i.week_key AND e.slot_index = i.slot_index
       WHERE ($1::text IS NULL OR i.week_key = $1)
       ORDER BY i.week_key DESC NULLS LAST, u.email NULLS LAST, i.slot_index ASC
       LIMIT $2`;
    let result;
    try {
      result = await pool.query(reviewsSqlFull, [weekKey, lim]);
    } catch (err) {
      if (err && err.code === '42703') {
        result = await pool.query(reviewsSqlLegacy, [weekKey, lim]);
      } else {
        throw err;
      }
    }
    const weeksResult = await pool.query(
      `SELECT week_key, COUNT(*)::int AS cnt
       FROM t_weekly_brief_digest_items
       GROUP BY week_key
       ORDER BY week_key DESC
       LIMIT 24`
    );
    return res.json({
      success: true,
      items: result.rows,
      weeks: weeksResult.rows
    });
  } catch (error) {
    console.error('brief-digest-reviews GET:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to load brief reviews',
      message: error.message
    });
  }
});

/**
 * POST /api/admin/brief-digest-reviews/evaluate
 * Body: { itemId: number } — run eval agent for one stored line item
 */
router.post('/brief-digest-reviews/evaluate', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const itemId = parseInt(req.body && req.body.itemId, 10);
    if (isNaN(itemId)) {
      return res.status(400).json({ success: false, error: 'itemId is required.' });
    }
    let rowQ;
    try {
      rowQ = await pool.query(
        `SELECT i.user_id, i.week_key, i.slot_index, i.trend_name, i.trend_summary, i.brief_summary,
                i.angle, i.shots, i.caption, i.notes,
                b.brand_name, b.brand_description
         FROM t_weekly_brief_digest_items i
         LEFT JOIN users u ON i.user_id = u.id::text
         LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
         WHERE i.id = $1`,
        [itemId]
      );
    } catch (err) {
      if (err && err.code === '42703') {
        rowQ = await pool.query(
          `SELECT i.user_id, i.week_key, i.slot_index, i.trend_name,
                  NULL::text AS trend_summary, NULL::text AS brief_summary,
                  i.angle, i.shots, i.caption, i.notes,
                  b.brand_name, b.brand_description
           FROM t_weekly_brief_digest_items i
           LEFT JOIN users u ON i.user_id = u.id::text
           LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
           WHERE i.id = $1`,
          [itemId]
        );
      } else {
        throw err;
      }
    }
    const row = rowQ.rows[0];
    if (!row) {
      return res.status(404).json({ success: false, error: 'Item not found.' });
    }
    const shots = parseBriefShotsJson(row.shots);
    const { score, rationale, model } = await evaluateBriefForBrand({
      brandName: row.brand_name || '—',
      brandDescription: row.brand_description || '',
      trendName: row.trend_name || '—',
      trendSummary: row.trend_summary,
      briefSummary: row.brief_summary,
      angle: row.angle,
      shots,
      caption: row.caption,
      notes: row.notes
    });
    await pool.query(
      `INSERT INTO t_brief_digest_eval (user_id, week_key, slot_index, eval_score, eval_rationale, model)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, week_key, slot_index)
       DO UPDATE SET eval_score = EXCLUDED.eval_score, eval_rationale = EXCLUDED.eval_rationale,
         model = EXCLUDED.model, created_at = NOW()`,
      [row.user_id, row.week_key, row.slot_index, score, rationale, model]
    );
    return res.json({ success: true, eval_score: score, eval_rationale: rationale, model });
  } catch (error) {
    console.error('brief-digest-reviews evaluate:', error);
    return res.status(500).json({
      success: false,
      error: 'Eval failed',
      message: error.message
    });
  }
});

/**
 * POST /api/admin/brief-digest-reviews/evaluate-missing
 * Body: { weekKey?: string, limit?: number } — eval rows that have no score yet
 */
router.post('/brief-digest-reviews/evaluate-missing', async (req, res) => {
  try {
    const isAdmin = await isAdminUser(req);
    if (!isAdmin) {
      return res.status(403).json({ success: false, error: 'Access denied. Admin only.' });
    }
    const weekKey =
      req.body && req.body.weekKey != null && String(req.body.weekKey).trim()
        ? String(req.body.weekKey).trim()
        : null;
    let lim = parseInt(req.body && req.body.limit, 10);
    if (!Number.isFinite(lim) || lim < 1) lim = 20;
    if (lim > 50) lim = 50;

    const pending = await pool.query(
      `SELECT i.id
       FROM t_weekly_brief_digest_items i
       LEFT JOIN t_brief_digest_eval e
         ON e.user_id = i.user_id AND e.week_key = i.week_key AND e.slot_index = i.slot_index
       WHERE e.id IS NULL
         AND ($1::text IS NULL OR i.week_key = $1)
       ORDER BY i.week_key DESC, i.id ASC
       LIMIT $2`,
      [weekKey, lim]
    );

    let done = 0;
    const errors = [];
    for (const r of pending.rows) {
      try {
        const itemId = r.id;
        let rowQ;
        try {
          rowQ = await pool.query(
            `SELECT i.user_id, i.week_key, i.slot_index, i.trend_name, i.trend_summary, i.brief_summary,
                    i.angle, i.shots, i.caption, i.notes,
                    b.brand_name, b.brand_description
             FROM t_weekly_brief_digest_items i
             LEFT JOIN users u ON i.user_id = u.id::text
             LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
             WHERE i.id = $1`,
            [itemId]
          );
        } catch (err) {
          if (err && err.code === '42703') {
            rowQ = await pool.query(
              `SELECT i.user_id, i.week_key, i.slot_index, i.trend_name,
                      NULL::text AS trend_summary, NULL::text AS brief_summary,
                      i.angle, i.shots, i.caption, i.notes,
                      b.brand_name, b.brand_description
               FROM t_weekly_brief_digest_items i
               LEFT JOIN users u ON i.user_id = u.id::text
               LEFT JOIN t_brand_settings b ON b.user_id = u.email OR b.user_id = u.id::text
               WHERE i.id = $1`,
              [itemId]
            );
          } else {
            throw err;
          }
        }
        const row = rowQ.rows[0];
        if (!row) continue;
        const shots = parseBriefShotsJson(row.shots);
        const { score, rationale, model } = await evaluateBriefForBrand({
          brandName: row.brand_name || '—',
          brandDescription: row.brand_description || '',
          trendName: row.trend_name || '—',
          trendSummary: row.trend_summary,
          briefSummary: row.brief_summary,
          angle: row.angle,
          shots,
          caption: row.caption,
          notes: row.notes
        });
        await pool.query(
          `INSERT INTO t_brief_digest_eval (user_id, week_key, slot_index, eval_score, eval_rationale, model)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, week_key, slot_index)
           DO UPDATE SET eval_score = EXCLUDED.eval_score, eval_rationale = EXCLUDED.eval_rationale,
             model = EXCLUDED.model, created_at = NOW()`,
          [row.user_id, row.week_key, row.slot_index, score, rationale, model]
        );
        done++;
      } catch (e) {
        errors.push({ itemId: r.id, message: e.message });
      }
    }
    return res.json({ success: true, evaluated: done, errors });
  } catch (error) {
    console.error('brief-digest-reviews evaluate-missing:', error);
    return res.status(500).json({
      success: false,
      error: 'Batch eval failed',
      message: error.message
    });
  }
});

module.exports = router;
