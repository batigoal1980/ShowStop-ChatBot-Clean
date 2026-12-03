# Paywall Migration Instructions

## Option 1: Run the Node.js Script (Recommended)

If you have network access and your `.env` file is configured:

```bash
node scripts/run-paywall-migration.js
```

## Option 2: Run SQL Directly

If you prefer to run SQL directly, connect to your database and run these commands:

### Using psql with connection string:

```bash
psql "postgresql://USER:PASSWORD@HOST:5432/prod_ad_insights" -f scripts/add-hidden-field-for-paywall.sql
```

### Or connect interactively and run:

```bash
psql "postgresql://USER:PASSWORD@HOST:5432/prod_ad_insights"
```

Then paste these SQL commands:

```sql
-- Add is_hidden to video library table
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Add is_hidden to content board briefs (ideas) table
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_is_hidden 
ON t_trend_spotter_library(user_id, is_hidden);

CREATE INDEX IF NOT EXISTS idx_content_board_briefs_is_hidden 
ON t_content_board_briefs(user_id, is_hidden);
```

## Option 3: Using a Database GUI Tool

If you use a tool like pgAdmin, DBeaver, or TablePlus:

1. Connect to your database: `prod_ad_insights` at `HOST:5432`
2. Open a SQL query window
3. Copy and paste the SQL commands from `scripts/add-hidden-field-for-paywall.sql`
4. Execute the query

## Verification

After running the migration, verify it worked:

```sql
-- Check if columns exist
SELECT column_name, data_type, column_default 
FROM information_schema.columns 
WHERE table_name IN ('t_trend_spotter_library', 't_content_board_briefs') 
AND column_name = 'is_hidden';

-- Should return 2 rows showing is_hidden columns
```

## What This Migration Does

- Adds `is_hidden` column to `t_trend_spotter_library` (videos)
- Adds `is_hidden` column to `t_content_board_briefs` (ideas)
- Creates indexes for better query performance
- Default value is `FALSE` (all existing records will be visible)

This allows the system to:
- Save videos/ideas even when users hit the paywall
- Hide them from non-paying users
- Automatically show them after payment

