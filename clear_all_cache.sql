-- Clear all analysis cache entries
-- This will force fresh analysis for all accounts

-- Show current cache stats before clearing
SELECT 
  analysis_type,
  COUNT(*) as entries,
  COUNT(DISTINCT account_id) as accounts
FROM t_daily_analysis_cache
GROUP BY analysis_type
ORDER BY entries DESC;

-- Delete all cache entries
DELETE FROM t_daily_analysis_cache;

-- Show confirmation
SELECT 'All cache entries cleared!' as message;
