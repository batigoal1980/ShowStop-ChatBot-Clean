-- Add user_id and org_id columns to t_usage_logs table
-- This migration adds user tracking capabilities to chat logs

-- Add user_id column (references the user who made the request)
ALTER TABLE t_usage_logs 
ADD COLUMN IF NOT EXISTS user_id INTEGER;

-- Add org_id column (references the organization/account context)
ALTER TABLE t_usage_logs 
ADD COLUMN IF NOT EXISTS org_id VARCHAR(50);

-- Add indexes for efficient querying by user and org
CREATE INDEX IF NOT EXISTS idx_usage_logs_user_id ON t_usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_org_id ON t_usage_logs(org_id);

-- Update the analytics view to include user and org information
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

-- Create a new view for user-specific analytics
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
    MIN(timestamp) as first_request,
    MAX(timestamp) as last_request,
    COUNT(DISTINCT session_id) as unique_sessions,
    COUNT(DISTINCT query_type) as unique_query_types
FROM t_usage_logs
WHERE user_id IS NOT NULL
GROUP BY user_id, org_id
ORDER BY total_requests DESC;

-- Create a view for organization-specific analytics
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
