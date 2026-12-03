-- Create table for storing Asset Analysis asset analysis results
CREATE TABLE IF NOT EXISTS t_asset_analysis (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(255) NOT NULL,
    raw_ad_id VARCHAR(255) NOT NULL,
    ad_name VARCHAR(500),
    campaign_name VARCHAR(500),
    asset_id VARCHAR(255) NOT NULL,
    asset_url TEXT,
    media_format VARCHAR(50), -- 'Image' or 'Video'
    visual_description TEXT,
    text_overlay_description TEXT,
    audio_description TEXT,
    most_distinct_thing TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    -- Ensure each asset is only analyzed once
    UNIQUE(account_id, asset_id)
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_account_id ON t_asset_analysis(account_id);
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_asset_id ON t_asset_analysis(asset_id);
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_ad_id ON t_asset_analysis(raw_ad_id);
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_created_at ON t_asset_analysis(created_at);
-- Composite index for efficient NOT EXISTS checks (account_id, asset_id)
-- Note: UNIQUE constraint already creates an index, but this explicit index ensures optimal performance
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_account_asset ON t_asset_analysis(account_id, asset_id);

