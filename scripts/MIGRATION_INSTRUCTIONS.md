# Database Migration Instructions

## Adding Library Columns Migration

The `add-library-columns.js` script adds three new columns to the `t_trend_spotter_library` table:
- `apify_posted_date` - Stores the date when the video was posted (from Apify metadata)
- `trend_id` - Links videos to trends
- `user_tags` - User-defined tags for videos

### Option 1: Run on Railway (Recommended)

The migration is already included in `update-trend-spotter-schema.sql`. To run it:

1. **Via Railway CLI:**
   ```bash
   railway run node scripts/run-trend-spotter-migration.js
   ```

2. **Or add to Railway deploy script:**
   Add this to your Railway deployment configuration to run migrations automatically.

### Option 2: Run SQL Directly

If you have direct database access:

```bash
psql $DATABASE_URL -f scripts/update-trend-spotter-schema.sql
```

### Option 3: Run Standalone Script

If you have DATABASE_URL set locally:

```bash
# Set your DATABASE_URL
export DATABASE_URL="your-railway-database-url"

# Run the migration
node scripts/add-library-columns.js
```

### Option 4: Manual SQL Execution

You can also run these SQL statements directly in your database:

```sql
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS apify_posted_date TIMESTAMP WITH TIME ZONE;

ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS trend_id INTEGER REFERENCES t_trend_spotter_templates(id) ON DELETE SET NULL;

ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS user_tags TEXT[] DEFAULT '{}';
```

## Note

The columns are already included in the `CREATE TABLE` statement in `update-trend-spotter-schema.sql`, so if you're creating a fresh database, they'll be created automatically. The `ALTER TABLE` statements are for existing databases.

