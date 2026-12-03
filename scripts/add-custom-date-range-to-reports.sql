-- Add custom date range columns to t_saved_reports table
-- This allows reports to save custom date ranges instead of just preset days

ALTER TABLE t_saved_reports 
ADD COLUMN IF NOT EXISTS start_date DATE,
ADD COLUMN IF NOT EXISTS end_date DATE;

-- Add comment
COMMENT ON COLUMN t_saved_reports.start_date IS 'Start date for custom date range reports';
COMMENT ON COLUMN t_saved_reports.end_date IS 'End date for custom date range reports';

-- Note: date_range_days will be NULL when start_date/end_date are used

