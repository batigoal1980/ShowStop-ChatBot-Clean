-- Track daily idea generations (batch generate-ideas / generate-ideas-from-video) for limit counting.
-- Count is added to briefs-with-status-ideas count so that generating 5 ideas uses 5 of the daily 5, even if none are added to the board.
CREATE TABLE IF NOT EXISTS t_daily_idea_generations (
  user_id VARCHAR NOT NULL,
  generation_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ideas_generated INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, generation_date)
);

COMMENT ON TABLE t_daily_idea_generations IS 'Daily count of ideas generated via generate-ideas / generate-ideas-from-video (counted toward 5/day limit even if not added to board)';
