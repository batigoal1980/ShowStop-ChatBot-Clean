-- Add derived pattern columns to t_asset_analysis table
-- These columns will store Hook, Messaging, and Concept patterns derived from the 4 AI labels

ALTER TABLE t_asset_analysis 
ADD COLUMN IF NOT EXISTS hook_pattern VARCHAR(255),
ADD COLUMN IF NOT EXISTS messaging_pattern VARCHAR(255),
ADD COLUMN IF NOT EXISTS concept_pattern VARCHAR(255);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_asset_analysis_hook_pattern ON t_asset_analysis(account_id, hook_pattern) WHERE hook_pattern IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asset_analysis_messaging_pattern ON t_asset_analysis(account_id, messaging_pattern) WHERE messaging_pattern IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asset_analysis_concept_pattern ON t_asset_analysis(account_id, concept_pattern) WHERE concept_pattern IS NOT NULL;

COMMENT ON COLUMN t_asset_analysis.hook_pattern IS 'Derived hook pattern from visual/audio/text analysis';
COMMENT ON COLUMN t_asset_analysis.messaging_pattern IS 'Derived messaging pattern from text/audio analysis';
COMMENT ON COLUMN t_asset_analysis.concept_pattern IS 'Derived concept pattern from visual/outlier analysis';




