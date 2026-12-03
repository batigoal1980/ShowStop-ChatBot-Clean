const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const crypto = require('crypto');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Get cached analysis result
router.post('/get', async (req, res) => {
  try {
    const { accountId, analysisType, dateRangeDays, adNameFilter } = req.body;
    
    if (!accountId || !analysisType) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    // Create filter signature for exact matching with consistent property order
    const filterSignature = adNameFilter ? JSON.stringify({
      keywords: adNameFilter.keywords || [],
      logic: adNameFilter.logic || 'AND', 
      mode: adNameFilter.mode || 'include'
    }) : null;

    // Handle NULL filter case properly for PostgreSQL
    let query, params;
    
    if (filterSignature === null) {
      query = `
        SELECT 
          analysis_data,
          created_at,
          generation_time_ms,
          access_count
        FROM t_daily_analysis_cache 
        WHERE account_id = $1 
          AND analysis_type = $2 
          AND (analysis_date = DATE(NOW() AT TIME ZONE 'America/Los_Angeles') 
               OR analysis_date = DATE(NOW() AT TIME ZONE 'America/Los_Angeles') + INTERVAL '1 day')
          AND date_range_days = $3
          AND ad_name_filter IS NULL
        ORDER BY created_at DESC 
        LIMIT 1
      `;
      params = [accountId, analysisType, dateRangeDays || 7];
    } else {
      query = `
        SELECT 
          analysis_data,
          created_at,
          generation_time_ms,
          access_count
        FROM t_daily_analysis_cache 
        WHERE account_id = $1 
          AND analysis_type = $2 
          AND analysis_date = CURRENT_DATE
          AND date_range_days = $3
          AND ad_name_filter = $4::jsonb
        ORDER BY created_at DESC 
        LIMIT 1
      `;
      params = [accountId, analysisType, dateRangeDays || 7, filterSignature];
    }

    const result = await pool.query(query, params);

    if (result.rows.length > 0) {
      // Update access tracking
      await pool.query(`
        UPDATE t_daily_analysis_cache 
        SET access_count = access_count + 1, last_accessed = NOW()
        WHERE account_id = $1 AND analysis_type = $2 AND analysis_date = CURRENT_DATE
      `, [accountId, analysisType]);

      res.json({
        success: true,
        cached: true,
        data: result.rows[0].analysis_data,
        metadata: {
          cached_at: result.rows[0].created_at,
          generation_time_ms: result.rows[0].generation_time_ms,
          access_count: result.rows[0].access_count + 1
        }
      });
    } else {
      res.json({
        success: true,
        cached: false,
        data: null
      });
    }
    
  } catch (error) {
    console.error('Error fetching cached analysis:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch cached analysis'
    });
  }
});

// Store analysis result in cache
router.post('/set', async (req, res) => {
  try {
    const { 
      accountId, 
      analysisType, 
      dateRangeDays, 
      adNameFilter, 
      analysisData, 
      generationTimeMs 
    } = req.body;
    
    if (!accountId || !analysisType || !analysisData) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    // Create filter signature for storage with consistent property order
    const filterSignature = adNameFilter ? JSON.stringify({
      keywords: adNameFilter.keywords || [],
      logic: adNameFilter.logic || 'AND',
      mode: adNameFilter.mode || 'include'
    }) : null;
    const dataSizeBytes = JSON.stringify(analysisData).length;

    // Handle NULL filter case properly for PostgreSQL
    let query, params;
    
    if (filterSignature === null) {
      query = `
        INSERT INTO t_daily_analysis_cache 
        (account_id, analysis_type, date_range_days, ad_name_filter, analysis_data, generation_time_ms, data_size_bytes)
        VALUES ($1, $2, $3, NULL, $4, $5, $6)
        ON CONFLICT (account_id, analysis_type, analysis_date, date_range_days, ad_name_filter) 
        DO UPDATE SET 
          analysis_data = EXCLUDED.analysis_data,
          generation_time_ms = EXCLUDED.generation_time_ms,
          data_size_bytes = EXCLUDED.data_size_bytes,
          created_at = NOW(),
          access_count = 1,
          last_accessed = NOW()
        RETURNING id, created_at
      `;
      params = [
        accountId,
        analysisType,
        dateRangeDays || 7,
        JSON.stringify(analysisData),
        generationTimeMs || 0,
        dataSizeBytes
      ];
    } else {
      query = `
        INSERT INTO t_daily_analysis_cache 
        (account_id, analysis_type, date_range_days, ad_name_filter, analysis_data, generation_time_ms, data_size_bytes)
        VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
        ON CONFLICT (account_id, analysis_type, analysis_date, date_range_days, ad_name_filter) 
        DO UPDATE SET 
          analysis_data = EXCLUDED.analysis_data,
          generation_time_ms = EXCLUDED.generation_time_ms,
          data_size_bytes = EXCLUDED.data_size_bytes,
          created_at = NOW(),
          access_count = 1,
          last_accessed = NOW()
        RETURNING id, created_at
      `;
      params = [
        accountId,
        analysisType,
        dateRangeDays || 7,
        filterSignature,
        JSON.stringify(analysisData),
        generationTimeMs || 0,
        dataSizeBytes
      ];
    }

    const result = await pool.query(query, params);

    res.json({
      success: true,
      cached: true,
      cache_id: result.rows[0].id,
      cached_at: result.rows[0].created_at
    });
    
  } catch (error) {
    console.error('Error storing analysis cache:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to store analysis cache'
    });
  }
});

// Clean up old cache entries (optional maintenance endpoint)
router.delete('/cleanup', async (req, res) => {
  try {
    const result = await pool.query(`
      DELETE FROM t_daily_analysis_cache 
      WHERE analysis_date < (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '30 days'
      RETURNING account_id, analysis_type, analysis_date
    `);

    res.json({
      success: true,
      deleted_count: result.rows.length,
      message: `Cleaned up ${result.rows.length} expired cache entries`
    });
    
  } catch (error) {
    console.error('Error cleaning up cache:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to clean up cache'
    });
  }
});

// Delete cache entries for specific account/analysis type
router.delete('/clear', async (req, res) => {
  try {
    const { accountId, analysisType, todayOnly } = req.body;
    
    if (!accountId) {
      return res.status(400).json({ success: false, error: 'Account ID is required' });
    }

    let query, params;
    
    // If todayOnly is true, only delete entries from today
    const todayCondition = todayOnly 
      ? `AND analysis_date = (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date`
      : '';
    
    if (analysisType) {
      query = `
        DELETE FROM t_daily_analysis_cache 
        WHERE account_id = $1 AND analysis_type = $2 ${todayCondition}
        RETURNING account_id, analysis_type, analysis_date, created_at
      `;
      params = [accountId, analysisType];
    } else {
      query = `
        DELETE FROM t_daily_analysis_cache 
        WHERE account_id = $1 ${todayCondition}
        RETURNING account_id, analysis_type, analysis_date, created_at
      `;
      params = [accountId];
    }

    const result = await pool.query(query, params);

    res.json({
      success: true,
      deleted_count: result.rows.length,
      deleted_entries: result.rows,
      message: `Cleared ${result.rows.length} cache entries for account ${accountId}${todayOnly ? ' (today only)' : ''}${analysisType ? ` and analysis type ${analysisType}` : ''}`
    });
    
  } catch (error) {
    console.error('Error clearing cache:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to clear cache entries',
      details: error.message
    });
  }
});

// Clear ALL cache entries (for all accounts)
router.delete('/clear-all', async (req, res) => {
  try {
    const query = `
      DELETE FROM t_daily_analysis_cache
      RETURNING account_id, analysis_type, analysis_date
    `;

    const result = await pool.query(query);

    res.json({
      success: true,
      deleted_count: result.rows.length,
      message: `Cleared all ${result.rows.length} cache entries from the database`,
      summary: result.rows.reduce((acc, row) => {
        const key = row.analysis_type;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    });
    
  } catch (error) {
    console.error('Error clearing all cache:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to clear all cache entries',
      details: error.message
    });
  }
});

// Get cache statistics
router.get('/stats', async (req, res) => {
  try {
    // First test if table exists
    const tableCheck = await pool.query(`
      SELECT COUNT(*) as table_exists 
      FROM information_schema.tables 
      WHERE table_name = 't_daily_analysis_cache' AND table_schema = 'public'
    `);
    
    if (tableCheck.rows[0].table_exists === '0') {
      return res.json({
        success: false,
        error: 'Cache table does not exist',
        table_exists: false
      });
    }

    const statsQuery = `
      SELECT 
        COALESCE(analysis_type, 'No data') as analysis_type,
        COALESCE(COUNT(*), 0) as total_entries,
        COALESCE(COUNT(DISTINCT account_id), 0) as unique_accounts,
        COALESCE(ROUND(AVG(generation_time_ms)), 0) as avg_generation_time_ms,
        COALESCE(ROUND(AVG(access_count)), 0) as avg_access_count,
        COALESCE(ROUND(AVG(data_size_bytes)), 0) as avg_data_size_bytes,
        MAX(created_at) as latest_cache,
        MIN(created_at) as oldest_cache
      FROM t_daily_analysis_cache 
      WHERE analysis_date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '7 days'
      GROUP BY analysis_type
      HAVING COUNT(*) > 0
      ORDER BY analysis_type
    `;

    const result = await pool.query(statsQuery);

    res.json({
      success: true,
      table_exists: true,
      stats: result.rows,
      total_cache_entries: result.rows.reduce((sum, row) => sum + parseInt(row.total_entries), 0)
    });
    
  } catch (error) {
    console.error('Error fetching cache stats:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch cache statistics',
      details: error.message
    });
  }
});

// Get cached AI summary
router.post('/summary/get', async (req, res) => {
  try {
    const { 
      accountId, 
      reportType, 
      dateRangeDays, 
      startDate, 
      endDate, 
      correlationMetric, 
      adNameFilter
    } = req.body;
    
    if (!accountId || !reportType) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    // Create filter signature for exact matching
    const filterSignature = adNameFilter ? JSON.stringify({
      keywords: adNameFilter.keywords || [],
      logic: adNameFilter.logic || 'AND', 
      mode: adNameFilter.mode || 'include'
    }) : null;

    // Build query based on date range type
    let query, params;
    
    if (startDate && endDate) {
      // Custom date range
      if (filterSignature === null) {
        query = `
          SELECT 
            summary_text,
            created_at,
            generation_time_ms,
            access_count
          FROM t_ai_summary_cache 
          WHERE account_id = $1 
            AND report_type = $2 
            AND start_date = $3
            AND end_date = $4
            AND correlation_metric = $5
            AND ad_name_filter IS NULL
          ORDER BY created_at DESC 
          LIMIT 1
        `;
        params = [accountId, reportType, startDate, endDate, correlationMetric || 'ROAS'];
      } else {
        query = `
          SELECT 
            summary_text,
            created_at,
            generation_time_ms,
            access_count
          FROM t_ai_summary_cache 
          WHERE account_id = $1 
            AND report_type = $2 
            AND start_date = $3
            AND end_date = $4
            AND correlation_metric = $5
            AND ad_name_filter = $6::jsonb
          ORDER BY created_at DESC 
          LIMIT 1
        `;
        params = [accountId, reportType, startDate, endDate, correlationMetric || 'ROAS', filterSignature];
      }
    } else {
      // Preset date range
      if (filterSignature === null) {
        query = `
          SELECT 
            summary_text,
            created_at,
            generation_time_ms,
            access_count
          FROM t_ai_summary_cache 
          WHERE account_id = $1 
            AND report_type = $2 
            AND date_range_days = $3
            AND correlation_metric = $4
            AND ad_name_filter IS NULL
          ORDER BY created_at DESC 
          LIMIT 1
        `;
        params = [accountId, reportType, dateRangeDays || 7, correlationMetric || 'ROAS'];
      } else {
        query = `
          SELECT 
            summary_text,
            created_at,
            generation_time_ms,
            access_count
          FROM t_ai_summary_cache 
          WHERE account_id = $1 
            AND report_type = $2 
            AND date_range_days = $3
            AND correlation_metric = $4
            AND ad_name_filter = $5::jsonb
          ORDER BY created_at DESC 
          LIMIT 1
        `;
        params = [accountId, reportType, dateRangeDays || 7, correlationMetric || 'ROAS', filterSignature];
      }
    }

    const result = await pool.query(query, params);

    if (result.rows.length > 0) {
      // Update access tracking
      const updateQuery = startDate && endDate
        ? `UPDATE t_ai_summary_cache 
           SET access_count = access_count + 1, last_accessed = NOW()
           WHERE account_id = $1 AND report_type = $2 AND start_date = $3 AND end_date = $4`
        : `UPDATE t_ai_summary_cache 
           SET access_count = access_count + 1, last_accessed = NOW()
           WHERE account_id = $1 AND report_type = $2 AND date_range_days = $3`;
      
      if (startDate && endDate) {
        await pool.query(updateQuery, [accountId, reportType, startDate, endDate]);
      } else {
        await pool.query(updateQuery, [accountId, reportType, dateRangeDays || 7]);
      }

      res.json({
        success: true,
        cached: true,
        summary: result.rows[0].summary_text,
        metadata: {
          cached_at: result.rows[0].created_at,
          generation_time_ms: result.rows[0].generation_time_ms,
          access_count: result.rows[0].access_count + 1
        }
      });
    } else {
      res.json({
        success: true,
        cached: false,
        summary: null
      });
    }
    
  } catch (error) {
    console.error('Error fetching cached AI summary:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch cached AI summary'
    });
  }
});

// Store AI summary in cache
router.post('/summary/set', async (req, res) => {
  try {
      const { 
      accountId, 
      reportType, 
      dateRangeDays, 
      startDate, 
      endDate, 
      correlationMetric, 
      adNameFilter,
      summaryText,
      generationTimeMs 
    } = req.body;
    
    if (!accountId || !reportType || !summaryText) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    // Create filter signature for storage
    const filterSignature = adNameFilter ? JSON.stringify({
      keywords: adNameFilter.keywords || [],
      logic: adNameFilter.logic || 'AND',
      mode: adNameFilter.mode || 'include'
    }) : null;

    // Build query based on date range type
    let query, params;
    
    if (startDate && endDate) {
      // Custom date range
      if (filterSignature === null) {
        query = `
          INSERT INTO t_ai_summary_cache 
          (account_id, report_type, start_date, end_date, correlation_metric, ad_name_filter, summary_text, generation_time_ms)
          VALUES ($1, $2, $3, $4, $5, NULL, $6, $7)
          ON CONFLICT (account_id, report_type, date_range_days, start_date, end_date, correlation_metric, ad_name_filter) 
          DO UPDATE SET 
            summary_text = EXCLUDED.summary_text,
            generation_time_ms = EXCLUDED.generation_time_ms,
            created_at = NOW(),
            access_count = 1,
            last_accessed = NOW()
          RETURNING id, created_at
        `;
          params = [
          accountId,
          reportType,
          startDate,
          endDate,
          correlationMetric || 'ROAS',
          summaryText,
          generationTimeMs || 0
        ];
      } else {
        query = `
          INSERT INTO t_ai_summary_cache 
          (account_id, report_type, start_date, end_date, correlation_metric, ad_name_filter, summary_text, generation_time_ms)
          VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
          ON CONFLICT (account_id, report_type, date_range_days, start_date, end_date, correlation_metric, ad_name_filter) 
          DO UPDATE SET 
            summary_text = EXCLUDED.summary_text,
            generation_time_ms = EXCLUDED.generation_time_ms,
            created_at = NOW(),
            access_count = 1,
            last_accessed = NOW()
          RETURNING id, created_at
        `;
          params = [
          accountId,
          reportType,
          startDate,
          endDate,
          correlationMetric || 'ROAS',
          filterSignature,
          summaryText,
          generationTimeMs || 0
        ];
      }
    } else {
      // Preset date range
      if (filterSignature === null) {
        query = `
          INSERT INTO t_ai_summary_cache 
          (account_id, report_type, date_range_days, correlation_metric, ad_name_filter, summary_text, generation_time_ms)
          VALUES ($1, $2, $3, $4, NULL, $5, $6)
          ON CONFLICT (account_id, report_type, date_range_days, start_date, end_date, correlation_metric, ad_name_filter) 
          DO UPDATE SET 
            summary_text = EXCLUDED.summary_text,
            generation_time_ms = EXCLUDED.generation_time_ms,
            created_at = NOW(),
            access_count = 1,
            last_accessed = NOW()
          RETURNING id, created_at
        `;
          params = [
          accountId,
          reportType,
          dateRangeDays || 7,
          correlationMetric || 'ROAS',
          summaryText,
          generationTimeMs || 0
        ];
      } else {
        query = `
          INSERT INTO t_ai_summary_cache 
          (account_id, report_type, date_range_days, correlation_metric, ad_name_filter, summary_text, generation_time_ms)
          VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
          ON CONFLICT (account_id, report_type, date_range_days, start_date, end_date, correlation_metric, ad_name_filter) 
          DO UPDATE SET 
            summary_text = EXCLUDED.summary_text,
            generation_time_ms = EXCLUDED.generation_time_ms,
            created_at = NOW(),
            access_count = 1,
            last_accessed = NOW()
          RETURNING id, created_at
        `;
          params = [
          accountId,
          reportType,
          dateRangeDays || 7,
          correlationMetric || 'ROAS',
          filterSignature,
          summaryText,
          generationTimeMs || 0
        ];
      }
    }

    const result = await pool.query(query, params);

    res.json({
      success: true,
      cached: true,
      cache_id: result.rows[0].id,
      cached_at: result.rows[0].created_at
    });
    
  } catch (error) {
    console.error('Error storing AI summary cache:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to store AI summary cache',
      details: error.message
    });
  }
});

module.exports = router;
