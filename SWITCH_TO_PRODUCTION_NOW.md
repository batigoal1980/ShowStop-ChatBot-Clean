# Switch to Stripe Production Mode - Step by Step

## ⚠️ IMPORTANT: This Will Charge Real Money!

Make sure you're ready before switching. Test mode is safe, production mode charges real money.

## Step 1: Get Your Live Stripe Secret Key

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. **Toggle to Live mode** (switch in top right - should say "Live mode" not "Test mode")
3. Navigate to **Developers** → **API keys**
4. Under **Secret key**, click **Reveal** (if hidden)
5. Copy the **Secret key** (it will start with `sk_live_...`)
   - ⚠️ **Important**: Must start with `sk_live_` NOT `sk_test_`

## Step 2: Create Production Webhook Endpoint

1. Still in **Live mode** in Stripe Dashboard
2. Navigate to **Developers** → **Webhooks**
3. Click **Add endpoint**
4. Enter your production webhook URL:
   ```
   https://your-production-domain.com/api/payment/webhook
   ```
   (Replace with your actual production domain)
5. Select these events:
   - ✅ `checkout.session.completed`
   - ✅ `customer.subscription.created`
   - ✅ `customer.subscription.updated`
   - ✅ `customer.subscription.deleted`
6. Click **Add endpoint**

## Step 3: Get Production Webhook Secret

1. Click on your newly created webhook endpoint
2. In the **Signing secret** section, click **Reveal**
3. Copy the secret (starts with `whsec_...`)
4. ⚠️ **Important**: This is DIFFERENT from your test webhook secret!

## Step 4: Update Environment Variables

Update these in your production environment (Railway, Heroku, etc.):

```bash
# Change from test to live
STRIPE_SECRET_KEY=sk_live_...  # Your LIVE key (NOT sk_test_...)
STRIPE_WEBHOOK_SECRET=whsec_...  # Your PRODUCTION webhook secret (from Step 3)

# Make sure these are set
NODE_ENV=production
FRONTEND_URL=https://your-production-domain.com  # Your actual production domain
CORS_ORIGIN=https://your-production-domain.com
```

**How to update in Railway:**
1. Go to your Railway project
2. Select your service
3. Go to **Variables** tab
4. Find `STRIPE_SECRET_KEY` → Update to `sk_live_...`
5. Find `STRIPE_WEBHOOK_SECRET` → Update to production webhook secret
6. Save changes (Railway will auto-redeploy)

**How to update in Heroku:**
```bash
heroku config:set STRIPE_SECRET_KEY=sk_live_... -a your-app-name
heroku config:set STRIPE_WEBHOOK_SECRET=whsec_... -a your-app-name
```

## Step 5: Verify the Switch

After updating environment variables and redeploying:

1. **Check server logs** - You should see:
   ```
   ⚠️ Stripe initialized in LIVE mode (will charge real money!)
   ```
   (NOT "TEST mode")

2. **Test the webhook:**
   - Go to Stripe Dashboard → Webhooks → Your production endpoint
   - Click **Send test webhook**
   - Select `checkout.session.completed`
   - Check your server logs - should see webhook received successfully

3. **Test with a small real payment:**
   - Use a real card (or test with a small amount)
   - Complete a payment
   - Verify user is unlocked
   - Check Stripe Dashboard → Payments - should see the payment

## Quick Checklist

- [ ] Toggled Stripe Dashboard to **Live mode**
- [ ] Copied **Live secret key** (`sk_live_...`)
- [ ] Created **new webhook endpoint** in Live mode
- [ ] Copied **production webhook secret** (`whsec_...`)
- [ ] Updated `STRIPE_SECRET_KEY` in production environment
- [ ] Updated `STRIPE_WEBHOOK_SECRET` in production environment
- [ ] Verified server logs show "LIVE mode"
- [ ] Tested webhook with Stripe Dashboard test webhook
- [ ] Ready to test with real payment

## What Changes

**Before (Test Mode):**
- Uses `sk_test_...` key
- Uses test webhook secret
- No real charges
- Test cards work

**After (Live Mode):**
- Uses `sk_live_...` key
- Uses production webhook secret
- **Charges real money!**
- Real cards only

## Rollback Plan

If something goes wrong:

1. **Switch back to test mode:**
   - Change `STRIPE_SECRET_KEY` back to `sk_test_...`
   - Change `STRIPE_WEBHOOK_SECRET` back to test webhook secret
   - Redeploy

2. **Process refunds if needed:**
   - Go to Stripe Dashboard → Payments
   - Find the payment
   - Click "Refund"

---

**Ready to switch?** ✅ Follow all steps above, then monitor closely!


