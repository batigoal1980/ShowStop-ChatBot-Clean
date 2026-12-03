/**
 * Slack OAuth Routes
 * Handles Slack app installation and webhook URL storage
 */

const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const axios = require('axios');
const EmailAuthService = require('../services/emailAuth');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize email auth service
const emailAuth = new EmailAuthService();

/**
 * Helper function to get authenticated user from session
 */
async function getSessionUser(req) {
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
    return null;
  }

  return await emailAuth.getSessionUser(sessionToken);
}

// Slack OAuth configuration
const SLACK_CLIENT_ID = process.env.SLACK_CLIENT_ID;
const SLACK_CLIENT_SECRET = process.env.SLACK_CLIENT_SECRET;
// Redirect URI should point to backend API endpoint
const SLACK_REDIRECT_URI = process.env.SLACK_REDIRECT_URI || `${process.env.BASE_URL || 'http://localhost:5001'}/api/slack/callback`;

/**
 * GET /api/slack/install
 * Redirects user to Slack OAuth authorization page
 * 
 * Automatically gets userId from authenticated session.
 * If not authenticated, userId can be provided as query param (for testing).
 */
router.get('/install', async (req, res) => {
  try {
    // Try to get userId from authenticated session first
    let userId = null;
    const user = await getSessionUser(req);
    if (user) {
      userId = user.id;
    }
    
    // Fallback to query param if not authenticated (for testing)
    if (!userId) {
      userId = req.query.userId;
    }

    if (!userId) {
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      return res.redirect(`${frontendUrl}/slack-install`);
    }

    if (!SLACK_CLIENT_ID) {
      return res.status(500).json({
        success: false,
        error: 'Slack app not configured. Please set SLACK_CLIENT_ID in environment variables.'
      });
    }

    // Store userId in state parameter for security
    const state = Buffer.from(JSON.stringify({ userId })).toString('base64');

    // Build OAuth URL
    // For incoming webhooks, request the 'incoming-webhook' scope (singular, with hyphen)
    // This scope must be explicitly requested in the OAuth URL
    // Make sure "Incoming Webhooks" is enabled in your Slack app settings
    const scopes = ['incoming-webhook'];
    const authUrl = `https://slack.com/oauth/v2/authorize?` +
      `client_id=${SLACK_CLIENT_ID}&` +
      `scope=${scopes.join(',')}&` +
      `redirect_uri=${encodeURIComponent(SLACK_REDIRECT_URI)}&` +
      `state=${encodeURIComponent(state)}`;

    console.log('🔗 Redirecting to Slack OAuth:', {
      clientId: SLACK_CLIENT_ID.substring(0, 10) + '...',
      scope: scopes.join(','),
      redirectUri: SLACK_REDIRECT_URI
    });

    res.redirect(authUrl);
  } catch (error) {
    console.error('Error initiating Slack OAuth:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to initiate Slack installation'
    });
  }
});

/**
 * GET /api/slack/callback
 * Handles Slack OAuth callback and stores webhook URL
 * 
 * Query params:
 * - code: Authorization code from Slack
 * - state: Base64-encoded JSON with userId
 */
router.get('/callback', async (req, res) => {
  try {
    const { code, state, error } = req.query;

    // Handle user cancellation
    if (error === 'access_denied') {
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=denied`);
    }

    if (!code || !state) {
      return res.status(400).json({
        success: false,
        error: 'Missing authorization code or state'
      });
    }

    // Decode state to get userId
    let userId;
    try {
      const decodedState = JSON.parse(Buffer.from(state, 'base64').toString());
      userId = decodedState.userId;
    } catch (e) {
      return res.status(400).json({
        success: false,
        error: 'Invalid state parameter'
      });
    }

    if (!SLACK_CLIENT_ID || !SLACK_CLIENT_SECRET) {
      return res.status(500).json({
        success: false,
        error: 'Slack app not configured'
      });
    }

    // Exchange code for access token
    const tokenResponse = await axios.post('https://slack.com/api/oauth.v2.access', null, {
      params: {
        client_id: SLACK_CLIENT_ID,
        client_secret: SLACK_CLIENT_SECRET,
        code: code,
        redirect_uri: SLACK_REDIRECT_URI
      }
    });

    if (!tokenResponse.data.ok) {
      console.error('Slack OAuth error:', tokenResponse.data);
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=error&message=${encodeURIComponent(tokenResponse.data.error || 'Unknown error')}`);
    }

    // Extract webhook URL from incoming_webhook
    const webhookUrl = tokenResponse.data.incoming_webhook?.url;

    if (!webhookUrl) {
      console.error('❌ Slack OAuth: No webhook URL in response:', tokenResponse.data);
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=error&message=${encodeURIComponent('No webhook URL received from Slack')}`);
    }

    // Convert userId to integer for database (users.id is INTEGER)
    const userIdInt = typeof userId === 'string' ? parseInt(userId, 10) : userId;
    
    console.log(`🔔 Slack OAuth: Storing webhook for userId ${userIdInt} (original: ${userId})`);

    // Store webhook URL in database
    const updateResult = await pool.query(
      'UPDATE users SET slack_webhook_url = $1 WHERE id = $2 RETURNING id, email',
      [webhookUrl, userIdInt]
    );

    if (updateResult.rows.length === 0) {
      console.error(`❌ Slack OAuth: User not found with id ${userIdInt}`);
      return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=error&message=${encodeURIComponent('User not found')}`);
    }

    console.log(`✅ Slack OAuth: Webhook stored successfully for user ${updateResult.rows[0].email} (id: ${userIdInt})`);

    // Redirect to success page
    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=success`);
  } catch (error) {
    console.error('Error handling Slack OAuth callback:', error);
    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?slack=error&message=${encodeURIComponent(error.message || 'Unknown error')}`);
  }
});

/**
 * GET /api/slack/status
 * Check if user has Slack webhook configured
 * 
 * Automatically gets userId from authenticated session.
 */
router.get('/status', async (req, res) => {
  try {
    // Try to get userId from authenticated session first
    let userId = null;
    const user = await getSessionUser(req);
    if (user) {
      userId = user.id;
    }
    
    // Fallback to query param if not authenticated (for testing)
    if (!userId) {
      userId = req.query.userId;
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated. Please log in or provide userId as query parameter.'
      });
    }

    const result = await pool.query(
      'SELECT slack_webhook_url FROM users WHERE id = $1',
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const hasWebhook = !!result.rows[0].slack_webhook_url;

    res.json({
      success: true,
      configured: hasWebhook,
      installUrl: hasWebhook ? null : '/api/slack/install'
    });
  } catch (error) {
    console.error('Error checking Slack status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to check Slack status'
    });
  }
});

/**
 * DELETE /api/slack/disconnect
 * Remove Slack webhook URL for a user
 * 
 * Automatically gets userId from authenticated session.
 */
router.delete('/disconnect', async (req, res) => {
  try {
    // Try to get userId from authenticated session first
    let userId = null;
    const user = await getSessionUser(req);
    if (user) {
      userId = user.id;
    }
    
    // Fallback to query param if not authenticated (for testing)
    if (!userId) {
      userId = req.query.userId;
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated. Please log in or provide userId as query parameter.'
      });
    }

    await pool.query(
      'UPDATE users SET slack_webhook_url = NULL WHERE id = $1',
      [userId]
    );

    res.json({
      success: true,
      message: 'Slack webhook disconnected'
    });
  } catch (error) {
    console.error('Error disconnecting Slack:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to disconnect Slack'
    });
  }
});

module.exports = router;
