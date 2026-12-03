-- Add composite index for efficient NOT EXISTS checks in getNewAssets query
-- This index optimizes the query that checks if assets have already been analyzed
CREATE INDEX IF NOT EXISTS idx_asset_analysis_asset_analysis_account_asset 
ON t_asset_analysis(account_id, asset_id);

-- Note: The UNIQUE constraint on (account_id, asset_id) already creates an index,
-- but this explicit index ensures optimal performance for NOT EXISTS subqueries

