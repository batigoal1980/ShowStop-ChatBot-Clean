-- Create table for caching AI-generated report summaries
CREATE TABLE IF NOT EXISTS t_ai_summary_cache (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(255) NOT NULL,
    report_type VARCHAR(100) NOT NULL, -- 'top-performing', 'ad-type-analysis', 'hook-analysis', etc.
    date_range_days INTEGER, -- For preset ranges (7, 14, 30, etc.)
    start_date DATE, -- For custom date ranges
    end_date DATE, -- For custom date ranges
    correlation_metric VARCHAR(50), -- 'ROAS', 'CTR', 'spend', etc.
    ad_name_filter JSONB, -- Store filter keywords and logic
    
    -- Cached summary
    summary_text TEXT NOT NULL,
    
    -- Metadata
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_accessed TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    access_count INTEGER DEFAULT 1,
    
    -- Performance metrics
    generation_time_ms INTEGER,
    
    -- Ensure one cache entry per account/report type/filters combination
    UNIQUE(account_id, report_type, date_range_days, start_date, end_date, correlation_metric, ad_name_filter)
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_ai_summary_cache_account_type ON t_ai_summary_cache(account_id, report_type);
CREATE INDEX IF NOT EXISTS idx_ai_summary_cache_created_at ON t_ai_summary_cache(created_at);

-- Create a cleanup view for old cache entries (older than 7 days)
CREATE OR REPLACE VIEW v_expired_ai_summary_cache AS
SELECT id, account_id, report_type, created_at
FROM t_ai_summary_cache
WHERE created_at < NOW() - INTERVAL '7 days'
ORDER BY created_at DESC;

-- Add comment to table
COMMENT ON TABLE t_ai_summary_cache IS 'Caches AI-generated report summaries to avoid redundant LLM calls and improve performance';

