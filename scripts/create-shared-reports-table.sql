-- Create table for storing shared reports
CREATE TABLE IF NOT EXISTS t_shared_reports (
  id SERIAL PRIMARY KEY,
  report_id VARCHAR(32) UNIQUE NOT NULL,
  account_id VARCHAR(255) NOT NULL,
  date_range TEXT NOT NULL,
  report_data JSONB NOT NULL,
  ai_insights JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  access_count INTEGER DEFAULT 0,
  last_accessed TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create index on report_id for fast lookups
CREATE INDEX IF NOT EXISTS idx_shared_reports_report_id ON t_shared_reports(report_id);

-- Create index on account_id for filtering by account
CREATE INDEX IF NOT EXISTS idx_shared_reports_account_id ON t_shared_reports(account_id);

-- Create index on created_at for sorting and cleanup operations
CREATE INDEX IF NOT EXISTS idx_shared_reports_created_at ON t_shared_reports(created_at);

-- Add comment to table
COMMENT ON TABLE t_shared_reports IS 'Stores shared creative performance reports with AI insights for persistent access';
