-- Add report_type column to t_saved_reports table
-- This stores the selected report type (top-performing, ad-type-analysis, etc.)
-- and ensures proper date range handling (preset days vs custom date range)

-- Add report_type column
ALTER TABLE t_saved_reports 
ADD COLUMN IF NOT EXISTS report_type VARCHAR(100);

-- Add comment
COMMENT ON COLUMN t_saved_reports.report_type IS 'Report type selected by user: top-performing, ad-type-analysis, copy-theme-analysis, creative-attributes, creative-breakdown';

-- Ensure start_date and end_date columns exist (from previous migration)
ALTER TABLE t_saved_reports 
ADD COLUMN IF NOT EXISTS start_date DATE,
ADD COLUMN IF NOT EXISTS end_date DATE;

-- Add comments for date columns
COMMENT ON COLUMN t_saved_reports.start_date IS 'Start date for custom date range reports (NULL when using preset days)';
COMMENT ON COLUMN t_saved_reports.end_date IS 'End date for custom date range reports (NULL when using preset days)';
COMMENT ON COLUMN t_saved_reports.date_range_days IS 'Number of days for preset date range (NULL when using custom date range)';

-- Create index on report_type for efficient querying
CREATE INDEX IF NOT EXISTS idx_saved_reports_report_type ON t_saved_reports(report_type);

-- Note: 
-- - When date_range_days is set, start_date and end_date should be NULL (preset range)
-- - When start_date and end_date are set, date_range_days should be NULL (custom range)
-- - report_type stores the selected report type from the Report Type tab

