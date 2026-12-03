const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const EmailAuthService = require('../services/emailAuth');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize email auth service
const emailAuth = new EmailAuthService({
  db: pool,
  appName: process.env.APP_NAME || 'ShowStop TrendSpotter',
  supportEmail: process.env.SUPPORT_EMAIL || 'support@showstop.com',
  // Increase rate limits for development/testing
  maxCodesPerHour: parseInt(process.env.MAX_CODES_PER_HOUR || '20'), // Increased from 5 to 20
  maxVerificationAttempts: parseInt(process.env.MAX_VERIFICATION_ATTEMPTS || '10'), // Increased from 5 to 10
  emailConfig: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    password: process.env.SMTP_PASSWORD,
    fromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
    fromName: process.env.SMTP_FROM_NAME || 'ShowStop ChatBot'
  }
});

/**
 * POST /api/auth/send-code
 * Send verification code to email
 */
router.post('/send-code', async (req, res) => {
  try {
    const { email } = req.body;
    
    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email is required'
      });
    }

    const ipAddress = req.ip || req.connection.remoteAddress;
    const userAgent = req.headers['user-agent'];

    const result = await emailAuth.sendVerificationCode(email, ipAddress, userAgent);

    if (result.success) {
      return res.json({
        success: true,
        message: result.message,
        expiresInMinutes: result.expiresInMinutes
      });
    } else {
      const statusCode = result.message.includes('Too many') ? 429 : 400;
      return res.status(statusCode).json({
        success: false,
        error: result.message
      });
    }
  } catch (error) {
    console.error('Error in send-code:', error);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred'
    });
  }
});

/**
 * POST /api/auth/verify-code
 * Verify code and create session
 */
router.post('/verify-code', async (req, res) => {
  try {
    const { email, code } = req.body;
    
    if (!email || !code) {
      return res.status(400).json({
        success: false,
        error: 'Email and code are required'
      });
    }

    const ipAddress = req.ip || req.connection.remoteAddress;
    const userAgent = req.headers['user-agent'];

    const result = await emailAuth.verifyCode(email, code, ipAddress, userAgent);

    if (result.success && result.result === 'SUCCESS') {
      // Set session cookie
      const cookieOptions = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: emailAuth.config.sessionDurationDays * 24 * 60 * 60 * 1000
      };

      res.cookie('session_token', result.sessionToken, cookieOptions);

      return res.json({
        success: true,
        message: result.message,
        user: result.user,
        sessionToken: result.sessionToken
      });
    } else {
      const statusCode = result.result === 'TOO_MANY_ATTEMPTS' || result.result === 'USER_LOCKED_OUT' ? 429 : 401;
      return res.status(statusCode).json({
        success: false,
        error: result.message
      });
    }
  } catch (error) {
    console.error('Error in verify-code:', error);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred'
    });
  }
});

/**
 * GET /api/auth/status
 * Check authentication status
 */
router.get('/status', async (req, res) => {
  try {
    // Try to get session token from cookie or Authorization header
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      // Support Bearer token format for backward compatibility
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.json({
        authenticated: false
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);

    if (!user) {
      // Clear invalid cookie
      res.clearCookie('session_token');
      return res.json({
        authenticated: false
      });
    }

    return res.json({
      authenticated: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isAdmin: user.isAdmin || false
      }
    });
  } catch (error) {
    console.error('Error in status:', error);
    return res.json({
      authenticated: false
    });
  }
});

/**
 * POST /api/auth/logout
 * Logout current user
 */
router.post('/logout', async (req, res) => {
  try {
    const sessionToken = req.cookies?.session_token || 
                        req.headers.authorization?.replace('Bearer ', '');

    if (sessionToken) {
      await emailAuth.logout(sessionToken);
    }

    res.clearCookie('session_token');

    return res.json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('Error in logout:', error);
    return res.status(500).json({
      success: false,
      error: 'Logout failed'
    });
  }
});

/**
 * GET /api/auth/verify
 * Legacy endpoint for backward compatibility - now uses session tokens
 */
router.get('/verify', async (req, res) => {
  try {
    // Try to get session token from cookie or Authorization header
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
      return res.status(401).json({
        success: false,
        error: 'No token provided'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid token'
      });
    }

    return res.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isAdmin: user.isAdmin || false
      }
    });
  } catch (error) {
    console.error('Error in verify:', error);
    return res.status(401).json({
      success: false,
      error: 'Invalid token'
    });
  }
});

// Test endpoint to check if auth is working
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: 'Email auth service is working',
    authMethod: 'email_verification_code'
  });
});

// Get available accounts
router.get('/accounts', async (req, res) => {
  try {
    console.log('🔍 Fetching available accounts from database...');
    
    const query = `
      SELECT DISTINCT 
        raw_account_id,
        name,
        balance
      FROM t_ad_account
      WHERE balance > 0
      ORDER BY name
    `;
    
    const result = await pool.query(query);
    const accounts = result.rows.map(row => ({
      id: row.raw_account_id,
      name: row.name
    }));
    
    console.log(`✅ Found ${accounts.length} accounts with positive balance`);
    
    res.json({
      success: true,
      accounts: accounts
    });
    
  } catch (error) {
    console.error('❌ Error fetching accounts:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch accounts',
      message: error.message
    });
  }
});

module.exports = router;
