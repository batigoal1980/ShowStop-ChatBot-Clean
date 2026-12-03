# Switching Stripe from Test Mode to Production Mode

## ⚠️ CRITICAL: Before You Switch

- **Test mode uses fake cards** - No real charges
- **Live mode charges REAL MONEY** - Make sure you're ready!
- **Webhook secrets are different** - You MUST update both key and webhook secret

## Step-by-Step Guide

### Step 1: Get Your Live Stripe Secret Key

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. **Toggle to Live mode** (switch in top right corner - it should say "Live mode" not "Test mode")
3. Navigate to **Developers** → **API keys**
4. Under **Secret key**, click **Reveal test key** (if shown) or look for the **Secret key** section
5. Copy the **Secret key** (it will start with `sk_live_...`)
   - ⚠️ **Important**: Make sure it starts with `sk_live_` NOT `sk_test_`

### Step 2: Get Your Production Webhook Secret

1. Still in **Live mode** in Stripe Dashboard
2. Navigate to **Developers** → **Webhooks**
3. **Create a NEW webhook endpoint** for production:
   - Click **Add endpoint**
   - Enter your production webhook URL:
     ```
     https://your-production-domain.com/api/payment/webhook
     ```
     (Replace `your-production-domain.com` with your actual domain)
   - Select these events:
     - ✅ `checkout.session.completed`
     - ✅ `customer.subscription.created`
     - ✅ `customer.subscription.updated`
     - ✅ `customer.subscription.deleted`
   - Click **Add endpoint**
4. **Get the webhook signing secret:**
   - Click on your newly created webhook endpoint
   - In the **Signing secret** section, click **Reveal**
   - Copy the secret (it will start with `whsec_...`)
   - ⚠️ **Important**: This is DIFFERENT from your test mode webhook secret!

### Step 3: Update Environment Variables in Production

Update these in your production environment (Railway, Heroku, etc.):

```bash
# Change from test to live
STRIPE_SECRET_KEY=sk_live_...  # Your LIVE key (NOT sk_test_...)
STRIPE_WEBHOOK_SECRET=whsec_...  # Your PRODUCTION webhook secret (from Step 2)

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

### Step 4: Verify the Switch

After updating environment variables and redeploying:

1. **Check server logs** - You should see:
   ```
   ⚠️  Stripe initialized in LIVE mode (will charge real money!)
   ```
   (NOT "TEST mode")

2. **Test the webhook:**
   - Go to Stripe Dashboard → Webhooks → Your production endpoint
   - Click **Send test webhook**
   - Select `checkout.session.completed`
   - Check your server logs - should see webhook received successfully

3. **Test with a small real payment:**
   - Use a real card (or Stripe's test card in live mode: `4242 4242 4242 4242`)
   - Complete a payment
   - Verify user is unlocked
   - Check Stripe Dashboard → Payments - should see the payment

### Step 5: Update Price ID (If Needed)

If you're using a specific price ID:

1. In Stripe Dashboard (Live mode), go to **Products**
2. Find your product
3. Copy the **Price ID** (starts with `price_...`)
4. Update `STRIPE_PRICE_ID` in your environment variables

## Common Mistakes to Avoid

❌ **Don't use test keys in production:**
- `sk_test_...` keys will NOT work in live mode
- Test webhook secrets won't work with live events

❌ **Don't forget to create a NEW webhook endpoint:**
- Test mode and Live mode have separate webhooks
- You need a webhook endpoint in Live mode

❌ **Don't forget to update FRONTEND_URL:**
- Make sure it points to your production domain
- Not `http://localhost:3000`

✅ **Do verify in server logs:**
- Check that it says "LIVE mode" not "TEST mode"
- Verify webhook events are being received

## Quick Checklist

- [ ] Toggled Stripe Dashboard to **Live mode**
- [ ] Copied **Live secret key** (`sk_live_...`)
- [ ] Created **new webhook endpoint** in Live mode
- [ ] Copied **production webhook secret** (`whsec_...`)
- [ ] Updated `STRIPE_SECRET_KEY` in production environment
- [ ] Updated `STRIPE_WEBHOOK_SECRET` in production environment
- [ ] Updated `FRONTEND_URL` to production domain
- [ ] Verified server logs show "LIVE mode"
- [ ] Tested webhook with Stripe Dashboard test webhook
- [ ] Tested with a real payment (small amount)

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

