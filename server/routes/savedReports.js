const express = require('express');
const router = express.Router();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// IMPORTANT: More specific routes must come BEFORE generic routes in Express!

// Get a specific saved report by ID
router.get('/report/:reportId', async (req, res) => {
  try {
    const { reportId } = req.params;
    console.log('📁 Backend: Loading report ID:', reportId);
    
    const query = `
      SELECT 
        id,
        report_name,
        account_id,
        dashboard_type,
        report_type,
        date_range_days,
        start_date,
        end_date,
        correlation_metric,
        ad_name_filter,
        custom_filters,
        created_at,
        updated_at,
        last_accessed,
        access_count
      FROM t_saved_reports
      WHERE id = $1
    `;
    
    console.log('📁 Backend: Executing query...');
    const result = await pool.query(query, [reportId]);
    console.log('📁 Backend: Query result:', result.rows.length, 'rows');
    
    if (result.rows.length === 0) {
      console.log('📁 Backend: Report not found');
      return res.status(404).json({
        success: false,
        error: 'Report not found'
      });
    }
    
    console.log('📁 Backend: Report found:', result.rows[0].report_name);
    
    // Update last_accessed and access_count
    await pool.query(
      'UPDATE t_saved_reports SET last_accessed = NOW(), access_count = access_count + 1 WHERE id = $1',
      [reportId]
    );
    
    console.log('📁 Backend: Sending response');
    res.json({
      success: true,
      report: result.rows[0]
    });
  } catch (error) {
    console.error('📁 Backend ERROR fetching saved report:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch saved report',
      details: error.message
    });
  }
});

// Get all saved reports for an account and dashboard type
router.get('/:accountId/:dashboardType', async (req, res) => {
  try {
    const { accountId, dashboardType } = req.params;
    console.log('📁 Backend: Loading reports for account:', accountId, 'dashboard:', dashboardType);
    
    const query = `
      SELECT 
        id,
        report_name,
        dashboard_type,
        report_type,
        date_range_days,
        start_date,
        end_date,
        correlation_metric,
        ad_name_filter,
        custom_filters,
        created_at,
        updated_at,
        last_accessed,
        access_count
      FROM t_saved_reports
      WHERE account_id = $1 AND dashboard_type = $2
      ORDER BY created_at DESC
    `;
    
    const result = await pool.query(query, [accountId, dashboardType]);
    console.log('📁 Backend: Found', result.rows.length, 'reports');
    
    res.json({
      success: true,
      reports: result.rows
    });
  } catch (error) {
    console.error('📁 Backend ERROR fetching saved reports:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch saved reports',
      details: error.message
    });
  }
});

// Save a new report
router.post('/save', async (req, res) => {
  try {
    const {
      reportName,
      accountId,
      dashboardType,
      reportType,
      dateRangeDays,
      startDate,
      endDate,
      correlationMetric,
      adNameFilter,
      customFilters
    } = req.body;
    
    // Validate required fields
    if (!reportName || !accountId || !dashboardType) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: reportName, accountId, dashboardType'
      });
    }
    
    // Ensure only one date range type is set
    const hasCustomRange = !!(startDate && endDate);
    const hasPresetRange = !!dateRangeDays;
    
    if (hasCustomRange && hasPresetRange) {
      console.warn('⚠️ Both custom and preset date ranges provided, using custom range');
    }
    
    // Determine final date range values
    let finalDateRangeDays = null;
    let finalStartDate = null;
    let finalEndDate = null;
    
    if (hasCustomRange) {
      // Custom date range: use start/end dates, clear preset days
      finalStartDate = startDate;
      finalEndDate = endDate;
      finalDateRangeDays = null;
    } else if (hasPresetRange) {
      // Preset date range: use days, clear custom dates
      finalDateRangeDays = dateRangeDays;
      finalStartDate = null;
      finalEndDate = null;
    }
    
    console.log('💾 Backend: Saving report with dates:', { 
      dateRangeDays: finalDateRangeDays, 
      startDate: finalStartDate, 
      endDate: finalEndDate,
      reportType: reportType || dashboardType,
      hasCustomRange,
      hasPresetRange
    });
    
    const query = `
      INSERT INTO t_saved_reports (
        report_name,
        account_id,
        dashboard_type,
        report_type,
        date_range_days,
        start_date,
        end_date,
        correlation_metric,
        ad_name_filter,
        custom_filters
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (account_id, dashboard_type, report_name)
      DO UPDATE SET
        report_type = EXCLUDED.report_type,
        date_range_days = EXCLUDED.date_range_days,
        start_date = EXCLUDED.start_date,
        end_date = EXCLUDED.end_date,
        correlation_metric = EXCLUDED.correlation_metric,
        ad_name_filter = EXCLUDED.ad_name_filter,
        custom_filters = EXCLUDED.custom_filters,
        updated_at = NOW()
      RETURNING *
    `;
    
    const result = await pool.query(query, [
      reportName,
      accountId,
      dashboardType,
      reportType || dashboardType, // Use reportType if provided, fallback to dashboardType
      finalDateRangeDays,
      finalStartDate,
      finalEndDate,
      correlationMetric || null,
      adNameFilter ? JSON.stringify(adNameFilter) : null,
      customFilters ? JSON.stringify(customFilters) : null
    ]);
    
    res.json({
      success: true,
      report: result.rows[0],
      message: 'Report saved successfully'
    });
  } catch (error) {
    console.error('Error saving report:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to save report',
      details: error.message
    });
  }
});

// Update an existing report
router.put('/update/:reportId', async (req, res) => {
  try {
    const { reportId } = req.params;
    const {
      reportName,
      dateRangeDays,
      correlationMetric,
      adNameFilter,
      customFilters
    } = req.body;
    
    const query = `
      UPDATE t_saved_reports
      SET
        report_name = COALESCE($1, report_name),
        date_range_days = COALESCE($2, date_range_days),
        correlation_metric = COALESCE($3, correlation_metric),
        ad_name_filter = COALESCE($4, ad_name_filter),
        custom_filters = COALESCE($5, custom_filters),
        updated_at = NOW()
      WHERE id = $6
      RETURNING *
    `;
    
    const result = await pool.query(query, [
      reportName || null,
      dateRangeDays || null,
      correlationMetric || null,
      adNameFilter ? JSON.stringify(adNameFilter) : null,
      customFilters ? JSON.stringify(customFilters) : null,
      reportId
    ]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Report not found'
      });
    }
    
    res.json({
      success: true,
      report: result.rows[0],
      message: 'Report updated successfully'
    });
  } catch (error) {
    console.error('Error updating report:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update report',
      details: error.message
    });
  }
});

// Delete a saved report
router.delete('/delete/:reportId', async (req, res) => {
  try {
    const { reportId } = req.params;
    
    const result = await pool.query(
      'DELETE FROM t_saved_reports WHERE id = $1 RETURNING report_name',
      [reportId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Report not found'
      });
    }
    
    res.json({
      success: true,
      message: `Report "${result.rows[0].report_name}" deleted successfully`
    });
  } catch (error) {
    console.error('Error deleting report:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete report',
      details: error.message
    });
  }
});

module.exports = router;

