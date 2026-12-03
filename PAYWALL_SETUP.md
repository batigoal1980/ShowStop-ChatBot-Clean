# Paywall System Setup

This document explains the paywall system that limits free tier users to:
- **30 library videos** maximum
- **3 idea generations** maximum

## Database Migration

First, run the database migration to add the payment status field:

```bash
node scripts/run-payment-migration.js
```

Or manually run the SQL:

```sql
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS has_paid BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_users_has_paid ON users(has_paid);
```

## How It Works

### 1. Limit Checking

The system checks user limits before:
- Adding videos to library (`/api/trend-spotter/library/add`)
- Generating ideas (`/api/trend-spotter/generate-ideas`)

If limits are exceeded, users are redirected to the payment page.

### 2. Payment Page

Users are redirected to `/payment` with query parameters:
- `reason`: Either 'video_limit' or 'idea_limit'
- `return`: The path to return to after payment

The payment page includes:
- Stripe Buy Button (embedded)
- Stripe Payment Link (alternative)
- Manual verification button

### 3. Payment Verification

After payment, users can click "I've Completed Payment - Verify Now" to check their payment status.

**Note**: Currently, payment verification requires manual database update. In production, you should:
1. Set up Stripe webhooks to automatically unlock users
2. Or manually update the database after verifying payment

## Manual User Unlock

To manually unlock a user after payment:

```sql
UPDATE users SET has_paid = true WHERE id = <user_id>;
```

Or via the API (requires admin key):

```bash
curl -X POST http://localhost:5001/api/payment/unlock \
  -H "Content-Type: application/json" \
  -H "x-admin-key: YOUR_ADMIN_KEY" \
  -d '{"userId": 123}'
```

Set `ADMIN_KEY` in your `.env` file.

## Stripe Integration

The payment page uses:
- **Buy Button ID**: `buy_btn_1SkSw7AeviOcJnAyBy1C8Ifp`
- **Publishable Key**: `pk_live_your_publishable_key`
- **Payment Link**: `https://buy.stripe.com/00weVcekS5OS33101X5c402`

## Production Setup

For production, you should:

1. **Set up Stripe Webhooks** (See [STRIPE_WEBHOOK_SETUP.md](./STRIPE_WEBHOOK_SETUP.md) for detailed instructions):
   - Install Stripe SDK: `npm install stripe`
   - Run Stripe migration: `node scripts/run-stripe-migration.js`
   - Configure webhook endpoint in Stripe Dashboard
   - Add environment variables: `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`
   - Webhook automatically unlocks users on successful payment

2. **Payment Verification**:
   - Webhooks verify Stripe signatures automatically
   - Users are linked by email or Stripe customer ID
   - Payment status is stored in `users.has_paid` field

3. **Optional: Payment History**:
   - Create `user_payments` table to track payment history
   - Store Stripe payment intent IDs
   - Track payment dates and amounts

## Testing

To test the paywall:

1. Create a test user
2. Add 30 videos or generate 3 ideas
3. Try to add another video or generate another idea
4. You should be redirected to the payment page
5. After payment, manually unlock the user:
   ```sql
   UPDATE users SET has_paid = true WHERE email = 'test@example.com';
   ```
6. User should now be able to continue

## Admin Bypass

Admin users (users with `isAdmin = true`) bypass all paywall checks automatically.

