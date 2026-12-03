# Railway Webhook Setup Guide

This guide explains how to set up Stripe webhooks for production on Railway.

## Prerequisites

1. **Railway deployment** - Your app should be deployed on Railway
2. **Stripe account** - Live mode enabled
3. **Stripe webhook secret** - From Stripe Dashboard

## Step 1: Get Your Railway URL

1. Go to your Railway project dashboard
2. Select your service
3. Go to **Settings** → **Networking**
4. Copy your **Public Domain** (e.g., `your-app.railway.app`)
5. Your webhook URL will be: `https://your-app.railway.app/api/payment/webhook`

## Step 2: Configure Stripe Webhook Endpoint

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Navigate to **Developers** → **Webhooks**
3. Click **Add endpoint**
4. Enter your webhook URL:
   ```
   https://your-app.railway.app/api/payment/webhook
   ```
5. Select events to listen for:
   - ✅ `checkout.session.completed` (Required)
   - ✅ `payment_intent.succeeded` (Backup)
   - ✅ `customer.subscription.created` (For subscriptions)
   - ✅ `customer.subscription.updated` (For subscriptions)
   - ✅ `customer.subscription.deleted` (For cancellations)
6. Click **Add endpoint**

## Step 3: Get Webhook Signing Secret

1. After creating the endpoint, click on it
2. In the **Signing secret** section, click **Reveal**
3. Copy the secret (starts with `whsec_`)
4. This is your production webhook secret

## Step 4: Add Environment Variables to Railway

1. Go to your Railway project dashboard
2. Select your service
3. Go to **Variables** tab
4. Add the following environment variables:

```bash
STRIPE_SECRET_KEY=sk_live_...  # Your live Stripe secret key
STRIPE_WEBHOOK_SECRET=whsec_...  # Your production webhook secret from Step 3
NODE_ENV=production
```

## Step 5: Verify Webhook Delivery

1. In Stripe Dashboard, go to your webhook endpoint
2. Click **Send test webhook**
3. Select `checkout.session.completed`
4. Check your Railway logs to see if webhook was received:
   ```
   ✅ Webhook received: checkout.session.completed
   💳 Processing checkout.session.completed: ...
   ```

## Step 6: Test with Real Payment

1. Use your Stripe payment link or buy button
2. Complete a test payment (use Stripe test card: `4242 4242 4242 4242`)
3. Check Railway logs for webhook processing
4. Verify user was unlocked in database

## User Linking in Production

### How Users Are Linked to Stripe:

1. **By Email** (Primary method):
   - When user completes payment, Stripe includes `customer_email` in webhook
   - System finds user by email: `SELECT id FROM users WHERE email = $1`
   - Links Stripe customer ID to user

2. **By Stripe Customer ID** (For subscriptions):
   - If user already has `stripe_customer_id` set, system uses that
   - For subscription events, system looks up by `stripe_customer_id`

### Important Notes:

- **User must exist in database** before payment
- **Email must match** between Stripe payment and your user database
- For subscriptions, customer ID is automatically linked on first payment

## Troubleshooting

### Webhook not received?

1. **Check Railway logs** for errors
2. **Verify webhook URL** is correct in Stripe Dashboard
3. **Check environment variables** are set correctly
4. **Verify webhook secret** matches between Stripe and Railway

### "User not found" error?

1. **Check email matches** - Payment email must match user email in database
2. **Check user exists** - User must be created before payment
3. **Check logs** - System logs which email/customer ID it's looking for

### Webhook signature verification failed?

1. **Verify STRIPE_WEBHOOK_SECRET** is set correctly
2. **Check webhook secret** matches the one from Stripe Dashboard
3. **Ensure secret is from production endpoint**, not test endpoint

## Testing Locally vs Production

### Local Development:
- Use Stripe CLI: `stripe listen --forward-to localhost:5001/api/payment/webhook`
- Use test webhook secret from Stripe CLI
- Test events: `stripe trigger checkout.session.completed`

### Production:
- Webhooks go directly to Railway URL
- Use production webhook secret from Stripe Dashboard
- Real payments trigger real webhooks

## Security Notes

- ✅ Webhook signature verification is enabled
- ✅ Only webhooks from Stripe are accepted
- ✅ User lookup by email/customer ID is secure
- ⚠️ Make sure `STRIPE_WEBHOOK_SECRET` is kept secret
- ⚠️ Never commit webhook secrets to git

## Next Steps

After setup:
1. Test with a real payment
2. Monitor Railway logs for webhook events
3. Verify users are being unlocked correctly
4. Set up monitoring/alerts for failed webhooks




