# Railway Deployment Checklist

## Pre-Deployment

### 1. Remove Test Mappings ✅
- [x] Removed hardcoded `user@example.com` test mapping
- [x] Removed `ALLOW_STRIPE_TEST_MAPPING` logic
- [x] System now uses real Stripe customer IDs and emails

### 2. Environment Variables

Add these to Railway **Variables** tab:

```bash
# Stripe (Production)
STRIPE_SECRET_KEY=sk_live_...  # Your live Stripe secret key
STRIPE_WEBHOOK_SECRET=whsec_...  # From Stripe Dashboard webhook endpoint

# Server
NODE_ENV=production
PORT=5001  # Or let Railway auto-assign

# Database (should already be set)
DATABASE_URL=postgresql://...

# Other required variables
ANTHROPIC_API_KEY=...
APIFY_API_TOKEN=...
GEMINI_API_KEY=...
JWT_SECRET=...
```

## Step-by-Step Railway Setup

### Step 1: Get Railway URL

1. Go to Railway project dashboard
2. Select your service
3. Go to **Settings** → **Networking**
4. Copy your **Public Domain** (e.g., `your-app.railway.app`)
5. Your webhook URL: `https://your-app.railway.app/api/payment/webhook`

### Step 2: Configure Stripe Webhook

1. Go to [Stripe Dashboard](https://dashboard.stripe.com/webhooks)
2. Click **Add endpoint**
3. Enter endpoint URL:
   ```
   https://your-app.railway.app/api/payment/webhook
   ```
4. Select events:
   - ✅ `checkout.session.completed`
   - ✅ `payment_intent.succeeded`
   - ✅ `customer.subscription.created`
   - ✅ `customer.subscription.updated`
   - ✅ `customer.subscription.deleted`
5. Click **Add endpoint**
6. Copy the **Signing secret** (starts with `whsec_`)
7. Add to Railway as `STRIPE_WEBHOOK_SECRET`

### Step 3: Deploy to Railway

1. Push your code to GitHub (if using GitHub integration)
2. Railway will auto-deploy
3. Or manually deploy via Railway CLI

### Step 4: Verify Deployment

1. Check Railway logs for:
   - ✅ Database connection successful
   - ✅ Server started on port
   - ✅ No errors

2. Test webhook endpoint:
   ```bash
   curl https://your-app.railway.app/api/payment/webhook
   # Should return 400 (expected - needs Stripe signature)
   ```

### Step 5: Test Webhook

1. In Stripe Dashboard, go to your webhook endpoint
2. Click **Send test webhook**
3. Select `checkout.session.completed`
4. Check Railway logs for:
   ```
   ✅ Webhook received: checkout.session.completed
   💳 Processing checkout.session.completed: ...
   ```

## How User Linking Works in Production

### Payment Flow:

1. **User clicks "Subscribe Now"** → Creates checkout session with user ID in metadata
2. **User completes payment** via Stripe Checkout
3. **Stripe sends webhook** to Railway endpoint
4. **System finds user** by (in order of preference):
   - **Metadata user_id** (most reliable - set when creating checkout session)
   - **Client reference ID** (also set when creating checkout session)
   - **Email** (from `customer_details.email` in webhook)
   - **Stripe Customer ID** (if user already has `stripe_customer_id` linked)
5. **System updates user**:
   - Sets `has_paid = true`
   - Stores `stripe_customer_id`
   - Sets `next_billing_date`

### Handling Email Mismatches:

**Problem**: User's ShowStop email might differ from Stripe payment email.

**Solution**: The system uses multiple fallback methods:
1. ✅ **Metadata user_id** - Most reliable (set when user clicks "Subscribe Now")
2. ✅ **Client reference ID** - Backup method
3. ✅ **Email matching** - Fallback if metadata not available
4. ✅ **Manual linking** - Users can manually link their Stripe Customer ID

### Manual Linking Option:

If payment email doesn't match, users can:
1. Get their Stripe Customer ID from Stripe receipt/email
2. Enter it in the subscription modal
3. Click "Link" to manually link their account

### Important Requirements:

- ✅ **User must exist** in database before payment
- ✅ **User must be logged in** when clicking "Subscribe Now" (to set metadata)
- ⚠️ **Email matching is fallback** - not required if metadata is set

### For New Users:

If a user doesn't exist when payment comes in:
1. Webhook will log: `❌ User not found for customer: email@example.com`
2. You'll need to either:
   - Create user account first, then process payment
   - Or manually link: `UPDATE users SET stripe_customer_id = 'cus_...' WHERE id = <user_id>`

## Testing Production Webhooks

### Option 1: Use Stripe Dashboard Test Webhook

1. Go to webhook endpoint in Stripe Dashboard
2. Click **Send test webhook**
3. Select event type
4. Check Railway logs

### Option 2: Use Real Test Payment

1. Use Stripe test mode payment link
2. Complete payment with test card: `4242 4242 4242 4242`
3. Webhook will fire automatically
4. Check Railway logs

## Monitoring

### Check Railway Logs:

```bash
# Via Railway Dashboard
# Go to your service → Logs tab
```

Look for:
- ✅ `✅ Webhook received: checkout.session.completed`
- ✅ `✅ User X unlocked successfully`
- ❌ `❌ User not found` - means email mismatch or user doesn't exist

### Common Issues:

1. **"User not found"**
   - Email in Stripe doesn't match email in database
   - User doesn't exist in database
   - Solution: Ensure user exists and emails match

2. **"Webhook signature verification failed"**
   - `STRIPE_WEBHOOK_SECRET` is wrong
   - Using test secret for production endpoint
   - Solution: Use production webhook secret from Stripe Dashboard

3. **Webhook not received**
   - Railway URL is wrong in Stripe Dashboard
   - Railway service is down
   - Solution: Verify URL and check Railway status

## Security Checklist

- [x] Removed test mappings
- [x] Webhook signature verification enabled
- [x] Environment variables set in Railway (not hardcoded)
- [x] `STRIPE_WEBHOOK_SECRET` is production secret
- [x] `NODE_ENV=production` is set

## Post-Deployment

1. ✅ Test webhook with Stripe Dashboard test webhook
2. ✅ Test with real test payment
3. ✅ Monitor logs for first few real payments
4. ✅ Set up alerts for failed webhooks (optional)

