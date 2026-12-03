-- Create table for storing pattern taxonomy
-- This ensures all ads share the same taxonomy for hook, messaging, and concept patterns

CREATE TABLE IF NOT EXISTS t_pattern_taxonomy (
    id SERIAL PRIMARY KEY,
    account_id VARCHAR(255) NOT NULL UNIQUE,
    hook_patterns JSONB NOT NULL, -- Array of hook pattern names
    messaging_patterns JSONB NOT NULL, -- Array of messaging pattern names
    concept_patterns JSONB NOT NULL, -- Array of concept pattern names
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for efficient querying
CREATE INDEX IF NOT EXISTS idx_pattern_taxonomy_account_id ON t_pattern_taxonomy(account_id);

COMMENT ON TABLE t_pattern_taxonomy IS 'Stores the common taxonomy for hook, messaging, and concept patterns per account';
COMMENT ON COLUMN t_pattern_taxonomy.hook_patterns IS 'Array of hook pattern names discovered from clustering';
COMMENT ON COLUMN t_pattern_taxonomy.messaging_patterns IS 'Array of messaging pattern names discovered from clustering';
COMMENT ON COLUMN t_pattern_taxonomy.concept_patterns IS 'Array of concept pattern names discovered from clustering';




