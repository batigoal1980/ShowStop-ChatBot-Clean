-- Create table for caching daily analysis results to improve performance
CREATE TABLE IF NOT EXISTS t_daily_analysis_cache (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(255) NOT NULL,
    analysis_type VARCHAR(100) NOT NULL, -- 'top_performing_ads', 'copy_theme_analysis', 'ad_type_analysis'
    analysis_date DATE NOT NULL DEFAULT CURRENT_DATE,
    date_range_days INTEGER NOT NULL, -- 7, 14, 30, 90, 365
    ad_name_filter JSONB, -- Store filter keywords and logic
    
    -- Cached analysis results
    analysis_data JSONB NOT NULL,
    
    -- Metadata
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_accessed TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    access_count INTEGER DEFAULT 1,
    
    -- Performance metrics
    generation_time_ms INTEGER,
    data_size_bytes INTEGER,
    
    -- Ensure one cache entry per account/analysis type/date/filters combination
    UNIQUE(account_id, analysis_type, analysis_date, date_range_days, ad_name_filter)
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_daily_analysis_cache_account_date ON t_daily_analysis_cache(account_id, analysis_date);
CREATE INDEX IF NOT EXISTS idx_daily_analysis_cache_type ON t_daily_analysis_cache(analysis_type);
CREATE INDEX IF NOT EXISTS idx_daily_analysis_cache_created_at ON t_daily_analysis_cache(created_at);

-- Create a cleanup view for old cache entries (older than 30 days)
CREATE OR REPLACE VIEW v_expired_analysis_cache AS
SELECT id, account_id, analysis_type, analysis_date, created_at
FROM t_daily_analysis_cache
WHERE analysis_date < CURRENT_DATE - INTERVAL '30 days'
ORDER BY analysis_date DESC;

-- Add comment to table
COMMENT ON TABLE t_daily_analysis_cache IS 'Caches expensive daily analysis results (top performing ads, copy themes, ad types) to improve dashboard performance';
