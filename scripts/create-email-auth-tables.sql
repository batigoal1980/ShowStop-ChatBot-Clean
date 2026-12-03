-- Email Authentication Tables Migration
-- Creates tables for email verification code authentication

-- Users table (if not exists)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(255),
    status VARCHAR(50) DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_login_at TIMESTAMP
);

-- Email verification codes table
CREATE TABLE IF NOT EXISTS email_verification_codes (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    code VARCHAR(10) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ip_address VARCHAR(45),
    user_agent TEXT,
    is_hashed BOOLEAN DEFAULT FALSE
);

-- User sessions table
CREATE TABLE IF NOT EXISTS user_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_token VARCHAR(255) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_active_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ip_address VARCHAR(45),
    user_agent TEXT
);

-- Auth failed attempts table (for rate limiting and brute force protection)
CREATE TABLE IF NOT EXISTS auth_failed_attempts (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    auth_method VARCHAR(50) NOT NULL DEFAULT 'email_verification_code',
    attempted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ip_address VARCHAR(45)
);

-- Auth lockouts table (for temporary lockouts after too many failed attempts)
CREATE TABLE IF NOT EXISTS auth_lockouts (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    auth_method VARCHAR(50) NOT NULL DEFAULT 'email_verification_code',
    locked_until TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(email, auth_method)
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_email_verification_codes_email ON email_verification_codes(email);
CREATE INDEX IF NOT EXISTS idx_email_verification_codes_expires_at ON email_verification_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(session_token);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_failed_attempts_email_method ON auth_failed_attempts(email, auth_method);
CREATE INDEX IF NOT EXISTS idx_auth_failed_attempts_attempted_at ON auth_failed_attempts(attempted_at);
CREATE INDEX IF NOT EXISTS idx_auth_lockouts_email_method ON auth_lockouts(email, auth_method);

-- Clean up expired codes and sessions periodically (can be run via cron)
-- DELETE FROM email_verification_codes WHERE expires_at < CURRENT_TIMESTAMP;
-- DELETE FROM user_sessions WHERE expires_at < CURRENT_TIMESTAMP;
-- DELETE FROM auth_failed_attempts WHERE attempted_at < CURRENT_TIMESTAMP - INTERVAL '24 hours';
-- DELETE FROM auth_lockouts WHERE locked_until < CURRENT_TIMESTAMP;

