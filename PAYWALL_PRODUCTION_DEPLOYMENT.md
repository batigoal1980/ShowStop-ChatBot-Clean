# Paywall Feature - Production Deployment Checklist

## Pre-Deployment Steps

### 0. Switch Stripe to Production Mode ⚠️ CRITICAL FIRST STEP

**Before deploying, you MUST switch from test mode to production mode:**

1. **Get Live Stripe Key:**
   - Go to Stripe Dashboard → Toggle to **Live mode**
   - Developers → API keys → Copy **Secret key** (`sk_live_...`)

2. **Create Production Webhook:**
   - Still in Live mode → Developers → Webhooks
   - Add endpoint: `https://your-production-domain.com/api/payment/webhook`
   - Select events: `checkout.session.completed`, `customer.subscription.*`
   - Copy the **Signing secret** (`whsec_...`)

3. **Update Environment Variables:**
   ```bash
   STRIPE_SECRET_KEY=sk_live_...  # NOT sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...  # Production webhook secret
   NODE_ENV=production
   FRONTEND_URL=https://your-production-domain.com
   ```

📖 **Detailed guide:** See `STRIPE_TEST_TO_PRODUCTION_SWITCH.md`

### 1. Run Database Migration on Production ⚠️ CRITICAL

**Connect to your production database and run:**

```sql
-- Add is_hidden to video library table
ALTER TABLE t_trend_spotter_library 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Add is_hidden to content board briefs (ideas) table
ALTER TABLE t_content_board_briefs 
ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT FALSE;

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_trend_spotter_library_is_hidden 
ON t_trend_spotter_library(user_id, is_hidden);

CREATE INDEX IF NOT EXISTS idx_content_board_briefs_is_hidden 
ON t_content_board_briefs(user_id, is_hidden);
```

**How to run:**
- Option 1: Using psql with connection string
  ```bash
  psql "postgresql://USER:PASSWORD@HOST:5432/prod_ad_insights" -f scripts/add-hidden-field-for-paywall.sql
  ```

- Option 2: Using database GUI (pgAdmin, DBeaver, TablePlus)
  - Connect to production database
  - Open SQL query window
  - Copy/paste the SQL commands above
  - Execute

- Option 3: Using Node.js script (if you have production access)
  ```bash
  # Make sure DATABASE_URL in .env points to production
  node scripts/run-paywall-migration.js
  ```

**Verify migration:**
```sql
-- Check if columns exist
SELECT column_name, data_type, column_default 
FROM information_schema.columns 
WHERE table_name IN ('t_trend_spotter_library', 't_content_board_briefs') 
AND column_name = 'is_hidden';
-- Should return 2 rows
```

### 2. Code Deployment

**Files changed:**
- ✅ `client/src/pages/TrendSpotter.js` - Added free tier limit message
- ✅ `server/routes/trendSpotter.js` - Paywall data preservation logic
- ✅ `server/routes/payment.js` - Auto-unhide on payment
- ✅ `scripts/process-trend-spotter-urls.js` - Hidden flag support

**Deploy steps:**
1. Commit all changes to git
2. Push to your production branch
3. Deploy to your hosting platform (Railway, Heroku, etc.)
4. Wait for deployment to complete

### 3. Verify Deployment

**Check server logs for:**
- ✅ No database errors
- ✅ Server started successfully
- ✅ No migration-related errors

**Test the feature:**

1. **Test video upload with paywall:**
   - As a non-paying user, try to upload more than 30 videos
   - Verify: Video is saved but hidden
   - Check database: `SELECT * FROM t_trend_spotter_library WHERE is_hidden = true;`
   - Verify: Video doesn't appear in library UI

2. **Test idea creation with paywall:**
   - As a non-paying user, try to create more than 3 ideas
   - Verify: Idea is saved but hidden
   - Check database: `SELECT * FROM t_content_board_briefs WHERE is_hidden = true;`
   - Verify: Idea doesn't appear in UI

3. **Test payment unlock:**
   - Complete a payment (or simulate webhook)
   - Verify: All hidden items are automatically unhidden
   - Check database: `SELECT COUNT(*) FROM t_trend_spotter_library WHERE is_hidden = true;` (should be 0 for that user)
   - Verify: Items now appear in UI

4. **Test subscription modal:**
   - Open subscription modal
   - Verify: Message "Non-payment users can upload up to 30 videos in the library and create up to 3 ideas" is displayed

## Post-Deployment Monitoring

### Monitor These Metrics:

1. **Database queries:**
   - Check for slow queries related to `is_hidden` filtering
   - Monitor index usage

2. **User experience:**
   - Monitor error logs for any issues with hidden items
   - Check if users are successfully seeing their data after payment

3. **Payment flow:**
   - Verify webhook is unhiding items correctly
   - Check logs for: `🔓 Unhidden X videos and Y ideas`

## Rollback Plan (If Needed)

If something goes wrong:

1. **Hide the feature temporarily:**
   - Remove the `is_hidden` filtering from queries (show all items)
   - Users will see all their data again

2. **Revert code:**
   - Revert to previous commit
   - Redeploy

3. **Database rollback (if needed):**
   ```sql
   -- Only if absolutely necessary - this will lose hidden item tracking
   ALTER TABLE t_trend_spotter_library DROP COLUMN IF EXISTS is_hidden;
   ALTER TABLE t_content_board_briefs DROP COLUMN IF EXISTS is_hidden;
   ```

## Quick Reference

### Key Features Deployed:
- ✅ Free tier limit message in subscription modal
- ✅ Videos saved even when hitting paywall (hidden until payment)
- ✅ Ideas saved even when hitting paywall (hidden until payment)
- ✅ Automatic unhide when payment is made
- ✅ Queries filter hidden items for non-paying users

### Database Changes:
- Added `is_hidden` column to `t_trend_spotter_library`
- Added `is_hidden` column to `t_content_board_briefs`
- Created indexes for performance

### Code Changes:
- Video upload: Saves with `is_hidden = true` when limit exceeded
- Idea creation: Saves with `is_hidden = true` when limit exceeded
- Payment webhook: Unhides all items for user
- All queries: Filter out hidden items unless user has paid

---

**Ready to deploy?** ✅ Complete all steps above, then monitor closely for the first few hours.

