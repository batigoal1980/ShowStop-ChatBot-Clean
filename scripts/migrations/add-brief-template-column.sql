-- Add template JSONB to content board briefs (stores full idea template: visual.people_characters, visual.locations, visual.shots, text_overlay, sound)
ALTER TABLE t_content_board_briefs
ADD COLUMN IF NOT EXISTS template JSONB;

COMMENT ON COLUMN t_content_board_briefs.template IS 'Full brief template from AI: visual.people_characters, visual.locations, visual.shots, text_overlay, sound (music, voiceover.script, sound_effects)';
