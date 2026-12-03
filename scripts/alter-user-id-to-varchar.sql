-- Alter user_id field in t_usage_logs table from INTEGER to VARCHAR
-- This migration changes the user_id field to support string-based user identifiers

-- First, drop the views that depend on user_id
DROP VIEW IF EXISTS v_user_analytics;
DROP VIEW IF EXISTS v_usage_analytics;
DROP VIEW IF EXISTS v_org_analytics;

-- Drop the existing index on user_id
DROP INDEX IF EXISTS idx_usage_logs_user_id;

-- Alter the user_id column to VARCHAR(255)
ALTER TABLE t_usage_logs 
ALTER COLUMN user_id TYPE VARCHAR(255);

-- Recreate the index on user_id with the new VARCHAR type
CREATE INDEX IF NOT EXISTS idx_usage_logs_user_id ON t_usage_logs(user_id);

-- Update the analytics views to handle VARCHAR user_id
CREATE OR REPLACE VIEW v_usage_analytics AS
SELECT 
    DATE_TRUNC('hour', timestamp) as hour_bucket,
    user_id,
    org_id,
    COUNT(*) as total_requests,
    COUNT(*) FILTER (WHERE success = true) as successful_requests,
    COUNT(*) FILTER (WHERE success = false) as failed_requests,
    ROUND(
        (COUNT(*) FILTER (WHERE success = true)::float / COUNT(*) * 100)::numeric, 2
    ) as success_rate,
    AVG(total_execution_time_ms) as avg_execution_time_ms,
    AVG(query_execution_time_ms) as avg_query_time_ms,
    AVG(translation_time_ms) as avg_translation_time_ms,
    AVG(row_count) as avg_row_count,
    AVG(assets_found) as avg_assets_found,
    COUNT(DISTINCT session_id) as unique_sessions
FROM t_usage_logs
GROUP BY DATE_TRUNC('hour', timestamp), user_id, org_id
ORDER BY hour_bucket DESC, user_id, org_id;

-- Update the user analytics view
CREATE OR REPLACE VIEW v_user_analytics AS
SELECT 
    user_id,
    org_id,
    COUNT(*) as total_requests,
    COUNT(*) FILTER (WHERE success = true) as successful_requests,
    COUNT(*) FILTER (WHERE success = false) as failed_requests,
    ROUND(
        (COUNT(*) FILTER (WHERE success = true)::float / COUNT(*) * 100)::numeric, 2
    ) as success_rate,
    AVG(total_execution_time_ms) as avg_execution_time_ms,
    AVG(query_execution_time_ms) as avg_query_time_ms,
    AVG(translation_time_ms) as avg_translation_time_ms,
    AVG(row_count) as avg_row_count,
    AVG(assets_found) as avg_assets_found,
    COUNT(DISTINCT session_id) as unique_sessions,
    MIN(timestamp) as first_request,
    MAX(timestamp) as last_request
FROM t_usage_logs
WHERE user_id IS NOT NULL
GROUP BY user_id, org_id
ORDER BY total_requests DESC;

-- Recreate the organization analytics view
CREATE OR REPLACE VIEW v_org_analytics AS
SELECT 
    org_id,
    COUNT(DISTINCT user_id) as unique_users,
    COUNT(*) as total_requests,
    COUNT(*) FILTER (WHERE success = true) as successful_requests,
    COUNT(*) FILTER (WHERE success = false) as failed_requests,
    ROUND(
        (COUNT(*) FILTER (WHERE success = true)::float / COUNT(*) * 100)::numeric, 2
    ) as success_rate,
    AVG(total_execution_time_ms) as avg_execution_time_ms,
    MIN(timestamp) as first_request,
    MAX(timestamp) as last_request,
    COUNT(DISTINCT session_id) as unique_sessions
FROM t_usage_logs
WHERE org_id IS NOT NULL
GROUP BY org_id
ORDER BY total_requests DESC;

-- Verify the change
SELECT 
    column_name, 
    data_type, 
    character_maximum_length,
    is_nullable
FROM information_schema.columns 
WHERE table_name = 't_usage_logs' 
AND column_name = 'user_id';
