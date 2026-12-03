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
 * Helper function to get user from session
 */
async function getSessionUser(req) {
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
      return null;
    }

    return await emailAuth.getSessionUser(sessionToken);
  } catch (error) {
    console.error('Error getting session user:', error);
    return null;
  }
}

/**
 * POST /api/feedback
 * Submit user feedback
 */
router.post('/', async (req, res) => {
  try {
    const user = await getSessionUser(req);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    const { overallRating, favoriteFeatures, topAsks } = req.body;

    // Validate overall rating
    if (!overallRating || overallRating < 1 || overallRating > 5) {
      return res.status(400).json({
        success: false,
        error: 'Overall rating must be between 1 and 5'
      });
    }

    // Validate favorite features (should be an array)
    const validFeatures = ['video_library', 'trend_library', 'content_brief'];
    const favoriteFeaturesArray = Array.isArray(favoriteFeatures) 
      ? favoriteFeatures.filter(f => validFeatures.includes(f))
      : [];

    // Insert feedback (with error handling for missing table)
    let result;
    try {
      result = await pool.query(
        `INSERT INTO t_user_feedback 
         (user_id, user_email, overall_rating, favorite_features, top_asks)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, created_at`,
        [
          user.email || user.id.toString(),
          user.email,
          parseInt(overallRating),
          favoriteFeaturesArray,
          topAsks || null
        ]
      );
    } catch (tableError) {
      // If table doesn't exist, create it and retry
      if (tableError.code === '42P01') {
        console.log('⚠️ Table t_user_feedback not found, creating it...');
        await pool.query(`
          CREATE TABLE IF NOT EXISTS t_user_feedback (
            id SERIAL PRIMARY KEY,
            user_id VARCHAR(255) NOT NULL,
            user_email VARCHAR(255),
            overall_rating INTEGER NOT NULL CHECK (overall_rating >= 1 AND overall_rating <= 5),
            favorite_features TEXT[] DEFAULT '{}',
            top_asks TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
          );
        `);
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_user_feedback_user_id ON t_user_feedback(user_id);
          CREATE INDEX IF NOT EXISTS idx_user_feedback_created_at ON t_user_feedback(created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_user_feedback_overall_rating ON t_user_feedback(overall_rating);
        `);
        console.log('✅ Table created, retrying insert...');
        
        // Retry the insert
        result = await pool.query(
          `INSERT INTO t_user_feedback 
           (user_id, user_email, overall_rating, favorite_features, top_asks)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, created_at`,
          [
            user.email || user.id.toString(),
            user.email,
            parseInt(overallRating),
            favoriteFeaturesArray,
            topAsks || null
          ]
        );
      } else {
        throw tableError;
      }
    }

    return res.json({
      success: true,
      message: 'Thank you for your feedback!',
      feedbackId: result.rows[0].id
    });
  } catch (error) {
    console.error('Error submitting feedback:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to submit feedback',
      message: error.message
    });
  }
});

module.exports = router;
