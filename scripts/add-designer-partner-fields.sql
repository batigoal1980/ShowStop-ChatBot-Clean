-- Add designer partner fields to users table
-- Allows marking users as designer partners with 1 month of unlimited benefits

ALTER TABLE users
ADD COLUMN IF NOT EXISTS is_designer_partner BOOLEAN DEFAULT FALSE;

ALTER TABLE users
ADD COLUMN IF NOT EXISTS designer_partner_benefits_until DATE;

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_users_is_designer_partner ON users(is_designer_partner);
CREATE INDEX IF NOT EXISTS idx_users_designer_partner_benefits_until ON users(designer_partner_benefits_until);

-- Example: set a user as designer partner with 1 month benefits
UPDATE users
SET 
  is_designer_partner = TRUE,
  designer_partner_benefits_until = (CURRENT_DATE + INTERVAL '1 month')
WHERE LOWER(email) = 'customer@example.com';

-- Set user@example.com as designer partner with 1 month benefits (for testing)
UPDATE users
SET 
  is_designer_partner = TRUE,
  designer_partner_benefits_until = (CURRENT_DATE + INTERVAL '1 month')
WHERE LOWER(email) = 'user@example.com';
