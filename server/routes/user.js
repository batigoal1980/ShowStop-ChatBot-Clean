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

/**
 * GET /api/user/preferences
 * Get user preferences (tour completion, welcome modal status, etc.)
 */
router.get('/preferences', async (req, res) => {
  try {
    const user = await getSessionUser(req);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    // Get user preferences from database
    const result = await pool.query(
      `SELECT tour_completed, welcome_modal_shown, COALESCE(onboarding_stage, 1) AS onboarding_stage 
       FROM users 
       WHERE id = $1`,
      [user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const preferences = result.rows[0];
    const stage = Math.min(6, Math.max(1, parseInt(preferences.onboarding_stage, 10) || 1));

    res.json({
      success: true,
      preferences: {
        tourCompleted: preferences.tour_completed || false,
        welcomeModalShown: preferences.welcome_modal_shown || false,
        onboardingStage: stage
      }
    });
  } catch (error) {
    console.error('Error fetching user preferences:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user preferences'
    });
  }
});

/**
 * PUT /api/user/preferences
 * Update user preferences (tour completion, welcome modal status, etc.)
 */
router.put('/preferences', async (req, res) => {
  try {
    const user = await getSessionUser(req);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const { tourCompleted, welcomeModalShown, onboardingStage } = req.body;

    // Build update query dynamically based on provided fields
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (tourCompleted !== undefined) {
      updates.push(`tour_completed = $${paramIndex}`);
      values.push(tourCompleted);
      paramIndex++;
    }

    if (welcomeModalShown !== undefined) {
      updates.push(`welcome_modal_shown = $${paramIndex}`);
      values.push(welcomeModalShown);
      paramIndex++;
    }

    if (onboardingStage !== undefined) {
      const stage = Math.min(6, Math.max(1, parseInt(onboardingStage, 10) || 1));
      updates.push(`onboarding_stage = $${paramIndex}`);
      values.push(stage);
      paramIndex++;
    }

    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No preferences to update'
      });
    }

    // Add user ID and updated_at
    values.push(user.id);
    const updateQuery = `
      UPDATE users 
      SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $${paramIndex}
      RETURNING tour_completed, welcome_modal_shown, COALESCE(onboarding_stage, 1) AS onboarding_stage
    `;

    const result = await pool.query(updateQuery, values);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const preferences = result.rows[0];
    const resStage = Math.min(6, Math.max(1, parseInt(preferences.onboarding_stage, 10) || 1));

    res.json({
      success: true,
      preferences: {
        tourCompleted: preferences.tour_completed || false,
        welcomeModalShown: preferences.welcome_modal_shown || false,
        onboardingStage: resStage
      }
    });
  } catch (error) {
    console.error('Error updating user preferences:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update user preferences'
    });
  }
});

module.exports = router;
