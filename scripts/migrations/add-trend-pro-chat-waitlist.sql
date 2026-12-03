-- Interest list for Trend Pro (IG-connected chat for deeper trend insights). Run against app DB.
CREATE TABLE IF NOT EXISTS t_trend_pro_chat_waitlist (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    feature_key VARCHAR(64) NOT NULL DEFAULT 'trend_pro_chat_v1',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_trend_pro_chat_waitlist_email_feature UNIQUE (email, feature_key)
);

CREATE INDEX IF NOT EXISTS idx_trend_pro_chat_waitlist_created_at ON t_trend_pro_chat_waitlist(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trend_pro_chat_waitlist_feature ON t_trend_pro_chat_waitlist(feature_key);
