-- Migration script to ensure database structure matches new trend template format
-- This script is idempotent and can be run multiple times safely

-- Ensure all new trend structure columns exist
DO $$
BEGIN
  -- Add hook column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'hook'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN hook JSONB;
  END IF;

  -- Add trend_type column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'trend_type'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN trend_type VARCHAR(50);
  END IF;

  -- Add trend_anchor column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'trend_anchor'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN trend_anchor JSONB;
  END IF;

  -- Add template column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'template'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN template JSONB;
  END IF;

  -- Add optimization_cues column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'optimization_cues'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN optimization_cues JSONB;
  END IF;

  -- Add why_it_works column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'why_it_works'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN why_it_works TEXT;
  END IF;

  -- Add difficulty_to_create column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'difficulty_to_create'
  ) THEN
    ALTER TABLE t_trend_spotter_templates ADD COLUMN difficulty_to_create JSONB;
  END IF;

  -- Add status column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' AND column_name = 'status'
  ) THEN
    ALTER TABLE t_trend_spotter_templates 
    ADD COLUMN status VARCHAR(50) DEFAULT 'pending' 
    CHECK (status IN ('pending', 'approved', 'rejected', 'draft'));
  END IF;
END $$;

-- Update existing trends to have default values for new fields if they're null
UPDATE t_trend_spotter_templates
SET 
  hook = COALESCE(hook, '{"visual": "", "text_overlay": "", "sound": ""}'::jsonb),
  trend_type = COALESCE(trend_type, 'format'),
  trend_anchor = COALESCE(trend_anchor, '{"type": "format"}'::jsonb),
  template = COALESCE(template, '{"visual": "", "text_overlay": "", "sound": ""}'::jsonb),
  optimization_cues = COALESCE(optimization_cues, '{"suggestedCaptions": [], "keyHashtags": []}'::jsonb),
  why_it_works = COALESCE(why_it_works, ''),
  difficulty_to_create = COALESCE(difficulty_to_create, '{"score": 3, "requirements": []}'::jsonb),
  status = COALESCE(status, 'pending')
WHERE 
  hook IS NULL 
  OR trend_type IS NULL 
  OR trend_anchor IS NULL 
  OR template IS NULL 
  OR optimization_cues IS NULL 
  OR why_it_works IS NULL 
  OR difficulty_to_create IS NULL
  OR status IS NULL;

-- Ensure content board briefs table has all required columns
DO $$
BEGIN
  -- Add notes column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_content_board_briefs' AND column_name = 'notes'
  ) THEN
    ALTER TABLE t_content_board_briefs ADD COLUMN notes TEXT;
  END IF;

  -- Add status column if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_content_board_briefs' AND column_name = 'status'
  ) THEN
    ALTER TABLE t_content_board_briefs 
    ADD COLUMN status VARCHAR(50) DEFAULT 'ideas' 
    CHECK (status IN ('ideas', 'inProgress', 'readyToPost', 'posted'));
  END IF;
END $$;

-- Create indexes if they don't exist
CREATE INDEX IF NOT EXISTS idx_trend_spotter_templates_status ON t_trend_spotter_templates(status);
CREATE INDEX IF NOT EXISTS idx_trend_spotter_templates_trend_type ON t_trend_spotter_templates(trend_type);
CREATE INDEX IF NOT EXISTS idx_content_board_briefs_status ON t_content_board_briefs(status);

-- Verify migration
DO $$
DECLARE
  missing_columns TEXT[];
BEGIN
  SELECT array_agg(column_name) INTO missing_columns
  FROM (
    SELECT 'hook' AS column_name
    UNION SELECT 'trend_type'
    UNION SELECT 'trend_anchor'
    UNION SELECT 'template'
    UNION SELECT 'optimization_cues'
    UNION SELECT 'why_it_works'
    UNION SELECT 'difficulty_to_create'
    UNION SELECT 'status'
  ) AS required
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 't_trend_spotter_templates' 
    AND column_name = required.column_name
  );
  
  IF array_length(missing_columns, 1) > 0 THEN
    RAISE EXCEPTION 'Missing columns: %', array_to_string(missing_columns, ', ');
  ELSE
    RAISE NOTICE 'Migration completed successfully. All required columns exist.';
  END IF;
END $$;

