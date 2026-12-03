const express = require('express');
const router = express.Router();
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Create shared report
router.post('/share', async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { accountId, accountName, dateRange, timestamp, reportData, createdAt, status } = req.body;
    
    // Validate required fields
    if (!accountId || !reportData) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Insert the shared report
    const query = `
      INSERT INTO shared_comprehensive_reports 
      (account_id, account_name, date_range, timestamp, report_data, created_at, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `;
    
    const values = [accountId, accountName, dateRange, timestamp, JSON.stringify(reportData), createdAt, status];
    const result = await client.query(query, values);
    
    res.json({ 
      success: true, 
      reportId: result.rows[0].id,
      message: 'Report shared successfully' 
    });
    
  } catch (error) {
    console.error('Error sharing report:', error);
    res.status(500).json({ error: 'Failed to share report' });
  } finally {
    client.release();
  }
});

// Get shared report by account name, date range, and timestamp
router.get('/:accountName/:dateRange/:timestamp', async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { accountName, dateRange, timestamp } = req.params;
    
    const query = `
      SELECT r.*, a.name as account_name 
      FROM shared_comprehensive_reports r
      LEFT JOIN t_ad_account a ON r.account_id = a.raw_account_id
      WHERE r.account_name = $1 AND r.date_range = $2 AND r.timestamp = $3
      ORDER BY r.created_at DESC
      LIMIT 1
    `;
    
    const result = await client.query(query, [accountName, dateRange, timestamp]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Report not found' });
    }
    
    const report = result.rows[0];
    
    res.json({ 
      success: true, 
      report: report 
    });
    
  } catch (error) {
    console.error('Error fetching shared report:', error);
    res.status(500).json({ error: 'Failed to fetch report' });
  } finally {
    client.release();
  }
});

// Get shared report by ID (legacy route for backward compatibility)
router.get('/:reportId', async (req, res) => {
  const client = await pool.connect();
  
  try {
    const { reportId } = req.params;
    
    // Check if it's a numeric ID (legacy format)
    if (!isNaN(reportId)) {
      const query = `
        SELECT r.*, a.name as account_name 
        FROM shared_comprehensive_reports r
        LEFT JOIN t_ad_account a ON r.account_id = a.raw_account_id
        WHERE r.id = $1
      `;
      
      const result = await client.query(query, [reportId]);
      
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Report not found' });
      }
      
      const report = result.rows[0];
      
      res.json({ 
        success: true, 
        report: report 
      });
    } else {
      // If not numeric, it might be the new format, try to parse it
      return res.status(404).json({ error: 'Report not found' });
    }
    
  } catch (error) {
    console.error('Error fetching shared report:', error);
    res.status(500).json({ error: 'Failed to fetch report' });
  } finally {
    client.release();
  }
});

module.exports = router;
