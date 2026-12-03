const express = require('express');
const router = express.Router();
const { Pool } = require('pg');

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

/**
 * Get time series performance data for a specific ad
 * Returns historical performance across multiple time periods
 */
router.get('/ad-performance-history', async (req, res) => {
  try {
    const { accountId, adId, dateRangeDays = 7, numberOfPeriods = 14, startDate, endDate } = req.query;

    if (!accountId || !adId) {
      return res.status(400).json({ 
        error: 'Missing required parameters: accountId and adId' 
      });
    }

    const periodsData = [];
    let dateRangeDaysNum = parseInt(dateRangeDays);
    const numberOfPeriodsNum = parseInt(numberOfPeriods);
    
    // Determine if using custom date range
    const useCustomRange = startDate && endDate;
    let customStartDate, customEndDate;
    
    if (useCustomRange) {
      // Parse dates as local dates to avoid timezone issues
      // Date strings like "2025-11-01" are parsed as UTC, which can shift by a day
      // Parse explicitly as local date: YYYY-MM-DD -> new Date(year, month-1, day)
      const parseLocalDate = (dateStr) => {
        const [year, month, day] = dateStr.split('-').map(Number);
        return new Date(year, month - 1, day);
      };
      
      customStartDate = parseLocalDate(startDate);
      customEndDate = parseLocalDate(endDate);
      // Calculate total days in custom range
      const totalDays = Math.ceil((customEndDate - customStartDate) / (1000 * 60 * 60 * 24)) + 1;
      
      // For custom ranges, period size = total days in the custom range
      // Each period will be the same size as the custom range
      dateRangeDaysNum = totalDays;
      
      console.log('📅 Using custom date range:', { 
        startDate, 
        endDate, 
        totalDays, 
        periodSize: dateRangeDaysNum,
        numberOfPeriods: numberOfPeriodsNum
      });
    }

    // Fetch data for each historical period
    for (let i = 0; i < numberOfPeriodsNum; i++) {
      let dateCondition;
      let periodLabel;
      let periodStart, periodEnd;
      let periodEndOffset, periodStartOffset; // For logging
      
      if (useCustomRange) {
        // For custom date range, period size = total days in the custom range
        // e.g., if custom range is Nov 1-10 (10 days), each period is 10 days
        // Period 0 (most recent) = custom range itself (Nov 1-10)
        // Period 1 = previous period (Oct 22-31)
        // Period 2 = period before that (Oct 12-21), etc.
        const periodSize = dateRangeDaysNum; // Already calculated as totalDays above
        
        if (i === 0) {
          // Period 0 uses the exact custom date range
          periodStart = new Date(customStartDate);
          periodEnd = new Date(customEndDate);
          periodEndOffset = 0;
          periodStartOffset = periodSize;
        } else {
          // Work backwards from custom range, creating periods of equal size
          periodEndOffset = i * periodSize;
          periodStartOffset = periodEndOffset + periodSize;
          
          // Calculate actual dates (working backwards from customEndDate)
          periodEnd = new Date(customEndDate);
          periodEnd.setDate(periodEnd.getDate() - periodEndOffset);
          
          periodStart = new Date(customEndDate);
          periodStart.setDate(periodStart.getDate() - (periodStartOffset - 1));
        }
        
        // Format dates as YYYY-MM-DD for SQL (using local time, not UTC)
        const formatLocalDate = (date) => {
          const year = date.getFullYear();
          const month = String(date.getMonth() + 1).padStart(2, '0');
          const day = String(date.getDate()).padStart(2, '0');
          return `${year}-${month}-${day}`;
        };
        
        const periodStartStr = formatLocalDate(periodStart);
        const periodEndStr = formatLocalDate(periodEnd);
        
        dateCondition = `adp.date >= '${periodStartStr}' AND adp.date <= '${periodEndStr}'`;
        
        // Format period label (MM/DD-MM/DD format)
        const startStr = `${String(periodStart.getMonth() + 1).padStart(2, '0')}/${String(periodStart.getDate()).padStart(2, '0')}`;
        const endStr = `${String(periodEnd.getMonth() + 1).padStart(2, '0')}/${String(periodEnd.getDate()).padStart(2, '0')}`;
        periodLabel = `${startStr}-${endStr}`;
      } else {
        // Original logic: periods going backwards from today
        // Use timezone-aware CURRENT_DATE to match dashboard table queries
        periodEndOffset = i * dateRangeDaysNum;
        periodStartOffset = periodEndOffset + dateRangeDaysNum;

        // For the current period (i=0), don't use upper bound to match table query exactly
        // Use same timezone as dashboard table: America/Los_Angeles
        dateCondition = periodEndOffset === 0
          ? `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodStartOffset} days'`
          : `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodStartOffset} days' AND adp.date <= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodEndOffset} days'`;
        
        // Calculate period label for preset range
        if (i === 0) {
          periodLabel = `Current (0-${dateRangeDaysNum - 1}d ago)`;
        } else {
          const startDay = periodEndOffset;
          const endDay = periodStartOffset - 1;
          periodLabel = `${startDay}-${endDay}d ago`;
        }
      }

      // Use the EXACT same query structure as Top Performing, but ensure we get only ONE row per ad
      // by aggregating at the ad level first, then joining to labelings
      // This prevents duplicate rows when an ad has multiple labelings
      const query = `
        WITH ad_performance AS (
          SELECT 
            a.raw_ad_id as ad_id,
            a.name as ad_name,
            SUM(adp.impressions) as total_impressions,
            SUM(adp.clicks) as total_clicks,
            SUM(adp.spend) as total_spend,
            SUM(adp.purchases) as total_purchases,
            SUM(adp.purchase_value) as total_revenue,
            ROUND((SUM(adp.clicks)::float / NULLIF(SUM(adp.impressions), 0) * 100)::numeric, 4) as ctr,
            ROUND((SUM(adp.purchase_value)::float / NULLIF(SUM(adp.spend), 0))::numeric, 2) as roas,
            ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.impressions), 0) * 1000)::numeric, 2) as cpm,
            ROUND((SUM(adp.spend)::float / NULLIF(SUM(adp.purchases), 0))::numeric, 2) as cpa,
            ROUND((AVG(adp.thumbstop) * 100)::numeric, 2) as hook_rate,
            ROUND((AVG(adp.hold_rate) * 100)::numeric, 2) as hold_rate
          FROM t_ad a
          JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
          WHERE adp.raw_account_id = $1
            AND a.raw_ad_id = $2
            AND ${dateCondition}
          GROUP BY a.raw_ad_id, a.name
        )
        SELECT 
          ap.*
        FROM ad_performance ap
        LIMIT 1
      `;

      // Only log full query for period 0 to avoid too much output
      if (i === 0) {
        console.log(`📊 Time Series Query (period ${i}):`, {
          dateCondition,
          periodLabel,
          accountId,
          adId,
          useCustomRange,
          dateRangeDaysNum,
          periodEndOffset,
          periodStartOffset,
          fullQuery: query
        });
      } else {
        console.log(`📊 Time Series Query (period ${i}):`, {
          dateCondition,
          periodLabel,
          accountId,
          adId
        });
      }
      
      const result = await pool.query(query, [accountId, adId]);
      
      // If multiple rows exist (due to multiple labelings), they should all have the same performance metrics
      // because performance is joined to the ad, not the labeling. However, if they differ, we need to
      // understand why. For now, let's use DISTINCT ON or aggregate at the SQL level to ensure we get
      // the correct single row per ad. Actually, let's check if rows have different metrics first.
      let periodData;
      if (result.rows.length > 0) {
        // Check if all rows have the same metrics (they should)
        const firstRow = result.rows[0];
        const allRowsSame = result.rows.every(row => 
          row.total_spend === firstRow.total_spend &&
          row.total_revenue === firstRow.total_revenue &&
          row.roas === firstRow.roas
        );
        
        if (!allRowsSame && i === 0) {
          console.log(`⚠️ WARNING: Ad ${adId} has ${result.rows.length} rows with DIFFERENT metrics!`);
          result.rows.forEach((row, idx) => {
            console.log(`📊 Row ${idx}: spend=${row.total_spend}, revenue=${row.total_revenue}, roas=${row.roas}`);
          });
        }
        
        // Use the first row (all should be identical if the query is correct)
        // But if they differ, we need to aggregate - but that would mean the query has a bug
        periodData = firstRow;
        
        if (result.rows.length > 1 && i === 0) {
          console.log(`ℹ️ Time Series: Ad ${adId} has ${result.rows.length} rows (multiple labelings). Using first row.`);
          console.log(`📊 Using Row 0: spend=${firstRow.total_spend}, revenue=${firstRow.total_revenue}, roas=${firstRow.roas}`);
        }
      } else {
        periodData = {
          total_spend: 0,
          total_revenue: 0,
          total_impressions: 0,
          total_clicks: 0,
          total_purchases: 0,
          roas: 0,
          ctr: 0,
          cpm: 0,
          cpa: 0,
          hook_rate: 0,
          hold_rate: 0
        };
      }
      
      if (i === 0) {
        const adName = periodData.ad_name || '';
        const isTargetAd = adName.includes('MissCereal-Replo_Talkover_081425');
        
        console.log(`📊 Period 0 Time Series Result:`, {
          dateCondition,
          adId,
          adName: adName.substring(0, 100),
          total_spend: periodData.total_spend,
          total_revenue: periodData.total_revenue,
          total_impressions: periodData.total_impressions,
          total_clicks: periodData.total_clicks,
          roas: periodData.roas,
          ctr: periodData.ctr,
          row_count: result.rows.length,
          fullRow: periodData
        });
        
        if (isTargetAd) {
          console.log(`\n🎯 ========== TARGET AD TIME SERIES QUERY ==========`);
          console.log(`🎯 Ad ID: ${adId}`);
          console.log(`🎯 Ad Name: ${adName}`);
          console.log(`🎯 Date Condition: ${dateCondition}`);
          console.log(`🎯 Period Label: ${periodLabel}`);
          console.log(`🎯 Account ID: ${accountId}`);
          console.log(`\n🎯 TIME SERIES SQL QUERY:`);
          console.log(query);
          console.log(`\n🎯 TIME SERIES Query Parameters: [${accountId}, ${adId}]`);
          console.log(`🎯 TIME SERIES Results:`, {
            total_spend: periodData.total_spend,
            total_revenue: periodData.total_revenue,
            roas: periodData.roas,
            ctr: periodData.ctr,
            total_impressions: periodData.total_impressions,
            total_clicks: periodData.total_clicks,
            row_count: result.rows.length,
            allRows: result.rows
          });
          console.log(`🎯 ============================================\n`);
        }
      }

      periodsData.push({
        period: i,
        periodLabel,
        ...periodData
      });
    }

    res.json({
      success: true,
      accountId,
      adId,
      adName: periodsData[0]?.ad_name || 'Unknown Ad',
      dateRangeDays: dateRangeDaysNum,
      numberOfPeriods: numberOfPeriodsNum,
      data: periodsData.reverse() // Reverse to show oldest first
    });

  } catch (error) {
    console.error('Error fetching ad performance history:', error);
    res.status(500).json({ 
      error: 'Failed to fetch ad performance history',
      details: error.message 
    });
  }
});

/**
 * Get aggregated time series performance data for a group of ads
 * Returns historical performance aggregated across multiple ads (e.g., ads in same cluster, type, or feature)
 */
router.post('/ad-group-performance-history', async (req, res) => {
  try {
    const { accountId, adIds, dateRangeDays = 7, numberOfPeriods = 14, groupName = 'Ad Group', startDate, endDate } = req.body;

    if (!accountId || !adIds || !Array.isArray(adIds) || adIds.length === 0) {
      return res.status(400).json({ 
        error: 'Missing required parameters: accountId and adIds (array)' 
      });
    }

    const periodsData = [];
    let dateRangeDaysNum = parseInt(dateRangeDays);
    const numberOfPeriodsNum = parseInt(numberOfPeriods);
    
    // Determine if using custom date range
    const useCustomRange = startDate && endDate;
    let customStartDate, customEndDate;
    
    if (useCustomRange) {
      // Parse dates as local dates to avoid timezone issues
      // Date strings like "2025-11-01" are parsed as UTC, which can shift by a day
      // Parse explicitly as local date: YYYY-MM-DD -> new Date(year, month-1, day)
      const parseLocalDate = (dateStr) => {
        const [year, month, day] = dateStr.split('-').map(Number);
        return new Date(year, month - 1, day);
      };
      
      customStartDate = parseLocalDate(startDate);
      customEndDate = parseLocalDate(endDate);
      
      // Calculate total days in custom range
      const totalDays = Math.ceil((customEndDate - customStartDate) / (1000 * 60 * 60 * 24)) + 1;
      
      // For custom ranges, period size = total days in the custom range
      // Each period will be the same size as the custom range
      dateRangeDaysNum = totalDays;
      
      console.log('📅 Using custom date range for group:', { 
        startDate, 
        endDate, 
        totalDays,
        periodSize: dateRangeDaysNum,
        numberOfPeriods: numberOfPeriodsNum
      });
    }

    // Fetch data for each historical period
    for (let i = 0; i < numberOfPeriodsNum; i++) {
      let dateCondition;
      let periodLabel;
      let periodStart, periodEnd;
      let periodEndOffset, periodStartOffset; // For logging
      
      if (useCustomRange) {
        // For custom date range, period size = total days in the custom range
        // e.g., if custom range is Nov 1-10 (10 days), each period is 10 days
        // Period 0 (most recent) = custom range itself (Nov 1-10)
        // Period 1 = previous period (Oct 22-31)
        // Period 2 = period before that (Oct 12-21), etc.
        const periodSize = dateRangeDaysNum; // Already calculated as totalDays above
        
        if (i === 0) {
          // Period 0 uses the exact custom date range
          periodStart = new Date(customStartDate);
          periodEnd = new Date(customEndDate);
          periodEndOffset = 0;
          periodStartOffset = periodSize;
        } else {
          // Work backwards from custom range, creating periods of equal size
          periodEndOffset = i * periodSize;
          periodStartOffset = periodEndOffset + periodSize;
          
          // Calculate actual dates (working backwards from customEndDate)
          periodEnd = new Date(customEndDate);
          periodEnd.setDate(periodEnd.getDate() - periodEndOffset);
          
          periodStart = new Date(customEndDate);
          periodStart.setDate(periodStart.getDate() - (periodStartOffset - 1));
        }
        
        // Format dates as YYYY-MM-DD for SQL (using local time, not UTC)
        const formatLocalDate = (date) => {
          const year = date.getFullYear();
          const month = String(date.getMonth() + 1).padStart(2, '0');
          const day = String(date.getDate()).padStart(2, '0');
          return `${year}-${month}-${day}`;
        };
        
        const periodStartStr = formatLocalDate(periodStart);
        const periodEndStr = formatLocalDate(periodEnd);
        
        dateCondition = `adp.date >= '${periodStartStr}' AND adp.date <= '${periodEndStr}'`;
        
        // Format period label (MM/DD-MM/DD format)
        const startStr = `${String(periodStart.getMonth() + 1).padStart(2, '0')}/${String(periodStart.getDate()).padStart(2, '0')}`;
        const endStr = `${String(periodEnd.getMonth() + 1).padStart(2, '0')}/${String(periodEnd.getDate()).padStart(2, '0')}`;
        periodLabel = `${startStr}-${endStr}`;
      } else {
        // Original logic: periods going backwards from today
        // Use timezone-aware CURRENT_DATE to match dashboard table queries
        periodEndOffset = i * dateRangeDaysNum;
        periodStartOffset = periodEndOffset + dateRangeDaysNum;

        // For the current period (i=0), don't use upper bound to match table query exactly
        // Use same timezone as dashboard table: America/Los_Angeles
        dateCondition = periodEndOffset === 0
          ? `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodStartOffset} days'`
          : `adp.date >= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodStartOffset} days' AND adp.date <= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${periodEndOffset} days'`;
        
        // Calculate period label for preset range
        if (i === 0) {
          periodLabel = `Current (0-${dateRangeDaysNum - 1}d ago)`;
        } else {
          const startDay = periodEndOffset;
          const endDay = periodStartOffset - 1;
          periodLabel = `${startDay}-${endDay}d ago`;
        }
      }

      const query = `
        WITH period_performance AS (
          SELECT 
            SUM(adp.spend) as total_spend,
            SUM(adp.purchase_value) as total_revenue,
            SUM(adp.impressions) as total_impressions,
            SUM(adp.clicks) as total_clicks,
            SUM(adp.purchases) as total_purchases,
            CASE 
              WHEN SUM(adp.spend) > 0 THEN SUM(adp.purchase_value)::float / SUM(adp.spend)
              ELSE 0 
            END as roas,
            CASE 
              WHEN SUM(adp.impressions) > 0 THEN (SUM(adp.clicks)::float / SUM(adp.impressions) * 100)
              ELSE 0 
            END as ctr,
            CASE 
              WHEN SUM(adp.impressions) > 0 THEN (SUM(adp.spend)::float / SUM(adp.impressions) * 1000)
              ELSE 0 
            END as cpm,
            CASE 
              WHEN SUM(adp.purchases) > 0 THEN SUM(adp.spend)::float / SUM(adp.purchases)
              ELSE 0 
            END as cpa
          FROM t_ad a
          JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
          WHERE adp.raw_account_id = $1
            AND a.raw_ad_id = ANY($2)
            AND ${dateCondition}
        ),
        video_metrics AS (
          SELECT 
            AVG(adp.thumbstop * 100) as hook_rate,
            AVG(adp.hold_rate * 100) as hold_rate
          FROM t_ad a
          JOIN t_ad_daily_performance adp ON a.raw_ad_id = adp.raw_ad_id
          WHERE adp.raw_account_id = $1
            AND a.raw_ad_id = ANY($2)
            AND ${dateCondition}
            AND (adp.thumbstop IS NOT NULL OR adp.hold_rate IS NOT NULL)
        )
        SELECT 
          pp.*,
          COALESCE(vm.hook_rate, 0) as hook_rate,
          COALESCE(vm.hold_rate, 0) as hold_rate
        FROM period_performance pp
        CROSS JOIN video_metrics vm
      `;

      console.log(`📊 Time Series Group Query (period ${i}):`, {
        dateCondition,
        periodLabel,
        accountId,
        adIdsCount: adIds.length,
        useCustomRange,
        dateRangeDaysNum,
        periodEndOffset,
        periodStartOffset
      });
      
      const result = await pool.query(query, [accountId, adIds]);
      
      if (i === 0) {
        console.log(`📊 Period 0 Group Result:`, {
          dateCondition,
          total_spend: result.rows[0]?.total_spend,
          total_revenue: result.rows[0]?.total_revenue,
          total_impressions: result.rows[0]?.total_impressions,
          total_clicks: result.rows[0]?.total_clicks,
          roas: result.rows[0]?.roas,
          row_count: result.rows.length,
          fullRow: result.rows[0]
        });
      }
      
      const periodData = result.rows.length > 0 ? result.rows[0] : {
        total_spend: 0,
        total_revenue: 0,
        total_impressions: 0,
        total_clicks: 0,
        total_purchases: 0,
        roas: 0,
        ctr: 0,
        cpm: 0,
        cpa: 0,
        hook_rate: 0,
        hold_rate: 0
      };

      periodsData.push({
        period: i,
        periodLabel,
        ...periodData
      });
    }

    res.json({
      success: true,
      accountId,
      groupName,
      adCount: adIds.length,
      dateRangeDays: dateRangeDaysNum,
      numberOfPeriods: numberOfPeriodsNum,
      data: periodsData.reverse() // Reverse to show oldest first
    });

  } catch (error) {
    console.error('Error fetching ad group performance history:', error);
    res.status(500).json({ 
      error: 'Failed to fetch ad group performance history',
      details: error.message 
    });
  }
});

module.exports = router;

