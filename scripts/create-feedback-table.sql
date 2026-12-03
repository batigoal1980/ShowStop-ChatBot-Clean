-- Create table for user feedback
CREATE TABLE IF NOT EXISTS t_user_feedback (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,
    user_email VARCHAR(255),
    overall_rating INTEGER NOT NULL CHECK (overall_rating >= 1 AND overall_rating <= 5),
    favorite_features TEXT[] DEFAULT '{}', -- Array of selected features: 'video_library', 'trend_library', 'content_brief'
    top_asks TEXT, -- Free text for user requests/suggestions
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_user_feedback_user_id ON t_user_feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_user_feedback_created_at ON t_user_feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_feedback_overall_rating ON t_user_feedback(overall_rating);
