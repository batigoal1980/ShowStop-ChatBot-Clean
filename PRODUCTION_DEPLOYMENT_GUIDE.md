# Production Deployment Guide - Payment System

This guide will help you deploy the payment system to production with Stripe Live mode.

## Prerequisites

- ✅ Payment system tested and working in test mode
- ✅ Stripe account with Live mode enabled
- ✅ Production deployment platform (Railway, Heroku, etc.)
- ✅ Production domain/URL configured

## Step 1: Update Environment Variables

### Required Production Environment Variables

Add these to your production environment (Railway, Heroku, etc.):

```bash
# Stripe Configuration (LIVE MODE)
STRIPE_SECRET_KEY=sk_live_...  # Your LIVE Stripe secret key (NOT test key!)
STRIPE_WEBHOOK_SECRET=whsec_...  # Production webhook secret (from Stripe Dashboard)
STRIPE_PRICE_ID=price_...  # Optional: Your production price ID
STRIPE_PAYMENT_LINK_ID=plink_...  # Optional: Your production payment link ID

# Server Configuration
NODE_ENV=production
PORT=5001  # Or let your platform auto-assign

# Frontend URL (IMPORTANT: Update to your production URL)
FRONTEND_URL=https://yourdomain.com  # Your production frontend URL
CORS_ORIGIN=https://yourdomain.com  # Your production frontend URL

# Database (should already be configured)
DATABASE_URL=postgresql://...

# Other required variables
ANTHROPIC_API_KEY=...
APIFY_API_TOKEN=...
GEMINI_API_KEY=...
JWT_SECRET=...  # Use a strong, unique secret in production
```

### ⚠️ Critical: Get Your Live Stripe Keys

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Make sure you're in **Live mode** (toggle in top right)
3. Navigate to **Developers** → **API keys**
4. Copy your **Secret key** (starts with `sk_live_`)
5. Add it to your environment as `STRIPE_SECRET_KEY`

## Step 2: Configure Stripe Webhook Endpoint

### Get Your Production Webhook URL

Your webhook URL will be:
```
https://your-production-domain.com/api/payment/webhook
```

### Create Webhook Endpoint in Stripe

1. Go to [Stripe Dashboard](https://dashboard.stripe.com) → **Developers** → **Webhooks**
2. Make sure you're in **Live mode** (toggle in top right)
3. Click **Add endpoint**
4. Enter your webhook URL:
   ```
   https://your-production-domain.com/api/payment/webhook
   ```
5. Select these events:
   - ✅ `checkout.session.completed` (Required - handles new payments)
   - ✅ `customer.subscription.created` (For subscription creation)
   - ✅ `customer.subscription.updated` (For subscription updates/cancellations)
   - ✅ `customer.subscription.deleted` (For subscription deletions)
6. Click **Add endpoint**

### Get Webhook Signing Secret

1. After creating the endpoint, click on it
2. In the **Signing secret** section, click **Reveal**
3. Copy the secret (starts with `whsec_`)
4. Add it to your production environment as `STRIPE_WEBHOOK_SECRET`

⚠️ **Important**: The webhook secret for Live mode is different from Test mode!

## Step 3: Update Frontend URL in Code

The payment redirect URLs need to point to your production frontend. The code uses `FRONTEND_URL` environment variable, but verify it's set correctly:

```bash
# In your production environment
FRONTEND_URL=https://yourdomain.com
```

This is used for:
- Payment success redirect: `{FRONTEND_URL}/trend-spotter?payment=success`
- Payment cancel redirect: `{FRONTEND_URL}/trend-spotter?payment=cancelled`

## Step 4: Verify Stripe Price ID (Optional but Recommended)

If you're using a specific price ID:

1. Go to Stripe Dashboard → **Products**
2. Find your product
3. Copy the **Price ID** (starts with `price_`)
4. Add to environment as `STRIPE_PRICE_ID`

Or let the system auto-detect it from your payment link.

## Step 5: Deploy to Production

1. **Push your code** to your repository
2. **Set all environment variables** in your deployment platform
3. **Deploy** your application
4. **Wait for deployment** to complete

## Step 6: Verify Deployment

### Check Server Logs

After deployment, check your server logs for:

```
✅ Stripe initialized in LIVE mode (will charge real money!)
✅ Server started on port 5001
✅ Database connection successful
```

### Test Webhook Endpoint

1. In Stripe Dashboard, go to your webhook endpoint
2. Click **Send test webhook**
3. Select `checkout.session.completed`
4. Check your server logs - you should see:
   ```
   🔔 Webhook request received
   ✅ Webhook signature verified: checkout.session.completed
   ```

### Test Payment Flow

1. Go to your production site
2. Try to subscribe (use a test card in Stripe's test mode first, or use a real card for a real test)
3. Complete the payment
4. Verify:
   - ✅ Redirects to success page
   - ✅ User is unlocked
   - ✅ Subscription status shows as active
   - ✅ Webhook was received (check Stripe Dashboard → Webhooks → Your endpoint → Recent events)

## Step 7: Monitor Webhooks

### In Stripe Dashboard

1. Go to **Developers** → **Webhooks** → Your endpoint
2. Check **Recent events** tab
3. Verify events are being received and processed successfully (green checkmarks)

### In Your Server Logs

Monitor for:
- ✅ Webhook signature verification success
- ✅ User unlock messages
- ✅ Subscription status updates

## Troubleshooting

### Webhook Not Receiving Events

1. **Check webhook URL**: Must be publicly accessible (no localhost)
2. **Check webhook secret**: Must match the secret from Stripe Dashboard (Live mode)
3. **Check events**: Make sure correct events are selected in Stripe Dashboard
4. **Check server logs**: Look for webhook errors

### Payment Succeeds But User Not Unlocked

1. **Check webhook delivery**: Go to Stripe Dashboard → Webhooks → Your endpoint → Recent events
2. **Check webhook logs**: Look for errors in the event details
3. **Check server logs**: Look for webhook processing errors
4. **Verify user email**: Make sure the email in Stripe matches the user's email in your system

### Duplicate Subscriptions

The system should automatically cancel duplicate subscriptions, but if you see issues:

1. Check server logs for warnings about duplicate subscriptions
2. Manually cancel duplicates in Stripe Dashboard if needed
3. The system will sync on next status check

## Security Checklist

- [ ] Using `sk_live_` key (not `sk_test_`)
- [ ] Using production webhook secret (not test secret)
- [ ] `NODE_ENV=production` set
- [ ] Strong `JWT_SECRET` set
- [ ] `FRONTEND_URL` points to production domain
- [ ] HTTPS enabled (required for Stripe)
- [ ] Webhook endpoint is publicly accessible
- [ ] Database credentials are secure

## Rollback Plan

If something goes wrong:

1. **Switch back to test mode**:
   - Change `STRIPE_SECRET_KEY` to test key
   - Update webhook to use test secret
   - Redeploy

2. **Disable payments temporarily**:
   - Remove or comment out payment buttons in frontend
   - Users can still access if already paid

3. **Manual user unlock**:
   - Update `has_paid = true` in database for affected users
   - Process refunds in Stripe Dashboard if needed

## Support

If you encounter issues:

1. Check server logs for error messages
2. Check Stripe Dashboard → Webhooks → Recent events
3. Verify all environment variables are set correctly
4. Test webhook endpoint manually using Stripe Dashboard

## Next Steps After Deployment

1. ✅ Monitor first few payments closely
2. ✅ Set up Stripe email notifications for failed payments
3. ✅ Set up monitoring/alerts for webhook failures
4. ✅ Document any custom configurations
5. ✅ Test cancellation flow
6. ✅ Test subscription renewal flow

