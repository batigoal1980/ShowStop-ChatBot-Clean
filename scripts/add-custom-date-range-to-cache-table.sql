-- Add custom date range columns to t_daily_analysis_cache table
-- This allows cache to store custom date ranges (e.g., Nov 1-10) instead of just preset days

ALTER TABLE t_daily_analysis_cache 
ADD COLUMN IF NOT EXISTS start_date DATE,
ADD COLUMN IF NOT EXISTS end_date DATE;

-- Add comments
COMMENT ON COLUMN t_daily_analysis_cache.start_date IS 'Start date for custom date range cache entries (NULL for preset ranges)';
COMMENT ON COLUMN t_daily_analysis_cache.end_date IS 'End date for custom date range cache entries (NULL for preset ranges)';

-- Note: 
-- - For preset ranges: date_range_days is set (e.g., 7, 14, 30), start_date and end_date are NULL
-- - For custom ranges: start_date and end_date are set, date_range_days is NULL or can be calculated

-- Drop the old unique constraint
ALTER TABLE t_daily_analysis_cache 
DROP CONSTRAINT IF EXISTS t_daily_analysis_cache_account_id_analysis_type_analysis_date_date_range_days_ad_name_filter_key;

-- Add new unique constraint that includes start_date and end_date
ALTER TABLE t_daily_analysis_cache 
ADD CONSTRAINT t_daily_analysis_cache_unique 
UNIQUE(account_id, analysis_type, analysis_date, date_range_days, start_date, end_date, ad_name_filter);

-- Create index for custom date range queries
CREATE INDEX IF NOT EXISTS idx_daily_analysis_cache_custom_range 
ON t_daily_analysis_cache(account_id, analysis_type, start_date, end_date) 
WHERE start_date IS NOT NULL AND end_date IS NOT NULL;



