const express = require('express');
const router = express.Router();
const chatService = require('../services/chatService');

// Process chat message
router.post('/message', async (req, res) => {
  try {
    const { message, chatHistory = [], dateRange = null, accountId = null } = req.body;
    
    if (!message || typeof message !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Message is required and must be a string'
      });
    }

    console.log(`🤖 Processing chat message: "${message}"`);
    if (dateRange) {
      console.log(`📅 Date range context: ${JSON.stringify(dateRange)}`);
    }
    
    // Extract user information from JWT token
    let userId = null;
    let orgId = null;
    
    try {
      const token = req.headers.authorization?.split(' ')[1];
      if (token) {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = String(decoded.userId);
        orgId = accountId; // Use accountId as orgId for now
      }
    } catch (error) {
      console.log('Could not extract user info from token:', error.message);
    }
    
    // Extract request information for logging
    const requestInfo = {
      userAgent: req.get('User-Agent'),
      ipAddress: req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'],
      chatHistory: chatHistory,
      dateRange: dateRange,
      accountId: accountId,
      userId: userId,
      orgId: orgId
    };
    
    const result = await chatService.processChatMessage(message, requestInfo);
    
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result
    });
    
  } catch (error) {
    console.error('Chat route error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Failed to process chat message'
    });
  }
});

// Get question suggestions
router.get('/suggestions', async (req, res) => {
  try {
    const suggestions = await chatService.generateSuggestions();
    
    res.json({
      success: true,
      suggestions
    });
  } catch (error) {
    console.error('Suggestions error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate suggestions'
    });
  }
});

// Get available metrics and dimensions
router.get('/metrics', async (req, res) => {
  try {
    const metrics = await chatService.getAvailableMetrics();
    
    res.json({
      success: true,
      metrics
    });
  } catch (error) {
    console.error('Metrics error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch available metrics'
    });
  }
});

// Get database schema information
router.get('/schema', async (req, res) => {
  try {
    const schema = await chatService.getDatabaseSchema();
    
    res.json({
      success: true,
      schema
    });
  } catch (error) {
    console.error('Schema error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch database schema'
    });
  }
});

// Analyze data using LLM (for copy clustering, ad name clustering, etc.)
router.post('/analyze', async (req, res) => {
  try {
    const { message, accountId, context } = req.body;
    
    if (!message || typeof message !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Message is required and must be a string'
      });
    }

    console.log(`🤖 Processing LLM analysis request: ${context || 'general'}`);
    console.log(`📝 Message length: ${message.length} characters`);
    
    // Extract request information for logging
    const requestInfo = {
      userAgent: req.get('User-Agent'),
      ipAddress: req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'],
      context: context,
      accountId: accountId,
      messageLength: message.length
    };
    
    // Use the specialized LLM analysis method
    const result = await chatService.analyzeDataWithLLM(message, context, requestInfo);
    
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      context: context,
      ...result
    });
    
  } catch (error) {
    console.error('Analysis route error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Failed to process analysis request'
    });
  }
});

// Execute custom SQL query (for advanced users)
router.post('/sql', async (req, res) => {
  try {
    const { query, accountId = null } = req.body;
    
    if (!query || typeof query !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'SQL query is required and must be a string'
      });
    }

    // Basic SQL injection protection - allow SELECT and WITH (CTE) statements
    const upperQuery = query.trim().toUpperCase();
    if (!upperQuery.startsWith('SELECT') && !upperQuery.startsWith('WITH')) {
      return res.status(400).json({
        success: false,
        error: 'Only SELECT and WITH (CTE) queries are allowed'
      });
    }
    
    // Additional safety check for WITH queries - must contain SELECT
    if (upperQuery.startsWith('WITH') && !upperQuery.includes('SELECT')) {
      return res.status(400).json({
        success: false,
        error: 'WITH queries must contain SELECT statements'
      });
    }

    const result = await chatService.executeQuery(query, accountId);
    
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result
    });
    
  } catch (error) {
    console.error('SQL execution error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to execute SQL query'
    });
  }
});

module.exports = router; 