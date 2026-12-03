-- Create table for shared comprehensive reports
CREATE TABLE IF NOT EXISTS shared_comprehensive_reports (
  id SERIAL PRIMARY KEY,
  account_id VARCHAR(255) NOT NULL,
  date_range INTEGER NOT NULL,
  report_data JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  status VARCHAR(50) DEFAULT 'completed',
  access_count INTEGER DEFAULT 0,
  last_accessed TIMESTAMP WITH TIME ZONE
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_account_id ON shared_comprehensive_reports(account_id);
CREATE INDEX IF NOT EXISTS idx_shared_comprehensive_reports_created_at ON shared_comprehensive_reports(created_at);

-- Add comment to table
COMMENT ON TABLE shared_comprehensive_reports IS 'Stores shared comprehensive creative reports with full data including assets, metrics, and LLM insights';
