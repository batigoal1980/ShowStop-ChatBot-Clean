-- Create table for brand settings
CREATE TABLE IF NOT EXISTS t_brand_settings (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL UNIQUE, -- One brand setting per user/account
    brand_name VARCHAR(500),
    brand_description TEXT,
    target_audience TEXT,
    content_themes TEXT, -- Content themes/style
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for efficient querying
CREATE INDEX IF NOT EXISTS idx_brand_settings_user_id ON t_brand_settings(user_id);

