-- Create table for saving custom report configurations
CREATE TABLE IF NOT EXISTS t_saved_reports (
    id SERIAL PRIMARY KEY,
    report_name VARCHAR(255) NOT NULL,
    account_id VARCHAR(255) NOT NULL,
    dashboard_type VARCHAR(100) NOT NULL, -- 'top_performing_ads', 'ad_type_analysis', 'hook_analysis', etc.
    
    -- Filter configuration
    date_range_days INTEGER, -- 7, 14, 30, 90, 365
    correlation_metric VARCHAR(50), -- 'roas', 'spend', 'revenue', 'ctr', 'cpa'
    ad_name_filter JSONB, -- Store filter keywords and logic: {keywords: [], logic: 'AND'/'OR', mode: 'include'/'exclude'}
    
    -- Additional filters (for future use)
    custom_filters JSONB,
    
    -- Metadata
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_accessed TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    access_count INTEGER DEFAULT 0,
    
    -- Ensure unique report names per account and dashboard type
    UNIQUE(account_id, dashboard_type, report_name)
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_saved_reports_account ON t_saved_reports(account_id);
CREATE INDEX IF NOT EXISTS idx_saved_reports_dashboard_type ON t_saved_reports(dashboard_type);
CREATE INDEX IF NOT EXISTS idx_saved_reports_created_at ON t_saved_reports(created_at DESC);

-- Add comment to table
COMMENT ON TABLE t_saved_reports IS 'Stores user-saved report configurations for quick access to commonly used filter combinations';

