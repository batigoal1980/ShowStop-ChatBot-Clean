# Stripe Webhook Setup Guide

This guide explains how to set up Stripe webhooks to automatically unlock users after successful payment.

## Prerequisites

1. **Install Stripe SDK**:
   ```bash
   npm install stripe
   ```

2. **Run database migration** to add Stripe customer ID field:
   ```bash
   node scripts/run-stripe-migration.js
   ```
   Or manually:
   ```sql
   ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id VARCHAR(255);
   CREATE INDEX IF NOT EXISTS idx_users_stripe_customer_id ON users(stripe_customer_id);
   ```

3. **Get your Stripe keys**:
   - Go to [Stripe Dashboard](https://dashboard.stripe.com)
   - Navigate to **Developers** → **API keys**
   - Copy your **Secret key** (starts with `sk_live_` or `sk_test_`)

## Environment Variables

Add these to your `.env` file:

```bash
# Stripe Configuration
STRIPE_SECRET_KEY=sk_live_...  # Your Stripe secret key
STRIPE_WEBHOOK_SECRET=whsec_...  # Your webhook signing secret (get from Stripe Dashboard)
```

## Setting Up Webhooks in Stripe Dashboard

### Step 1: Create Webhook Endpoint

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Navigate to **Developers** → **Webhooks**
3. Click **Add endpoint**
4. Enter your webhook URL:
   - **Production**: `https://yourdomain.com/api/payment/webhook`
   - **Development**: Use [Stripe CLI](#testing-with-stripe-cli) or [ngrok](#testing-with-ngrok)
5. Select events to listen for:
   - `checkout.session.completed` ✅ (Required)
   - `payment_intent.succeeded` ✅ (Backup)
   - `customer.subscription.created` (Optional, for subscriptions)
   - `customer.subscription.updated` (Optional, for subscriptions)
6. Click **Add endpoint**

### Step 2: Get Webhook Signing Secret

1. After creating the endpoint, click on it
2. In the **Signing secret** section, click **Reveal**
3. Copy the secret (starts with `whsec_`)
4. Add it to your `.env` file as `STRIPE_WEBHOOK_SECRET`

## How It Works

### Payment Flow

1. User clicks Stripe Buy Button or Payment Link
2. User completes payment on Stripe
3. Stripe sends webhook to `/api/payment/webhook`
4. Server verifies webhook signature
5. Server processes `checkout.session.completed` event
6. Server finds user by email or Stripe customer ID
7. Server unlocks user: `UPDATE users SET has_paid = true`
8. User can now continue using the app

### User Linking

The webhook links users to Stripe customers in two ways:

1. **By Email**: If the payment includes customer email, it finds the user by email
2. **By Customer ID**: If user already has `stripe_customer_id`, it uses that

To link a user before payment (optional), you can store the Stripe customer ID:

```sql
UPDATE users SET stripe_customer_id = 'cus_...' WHERE id = <user_id>;
```

## Testing

### Option 1: Using Stripe CLI (Recommended for Development)

1. **Install Stripe CLI**:
   ```bash
   # macOS
   brew install stripe/stripe-cli/stripe
   
   # Or download from: https://stripe.com/docs/stripe-cli
   ```

2. **Login to Stripe**:
   ```bash
   stripe login
   ```

3. **Forward webhooks to local server**:
   ```bash
   stripe listen --forward-to localhost:5001/api/payment/webhook
   ```

4. **Copy the webhook signing secret** shown in the terminal (starts with `whsec_`)
   - Add it to `.env` as `STRIPE_WEBHOOK_SECRET`

5. **Trigger test events**:
   ```bash
   # Test checkout completion
   stripe trigger checkout.session.completed
   
   # Test payment intent
   stripe trigger payment_intent.succeeded
   ```

### Option 2: Using ngrok (For Testing with Real Stripe Dashboard)

1. **Install ngrok**:
   ```bash
   # macOS
   brew install ngrok
   ```

2. **Start your server**:
   ```bash
   npm run server
   ```

3. **Start ngrok tunnel**:
   ```bash
   ngrok http 5001
   ```

4. **Copy the HTTPS URL** (e.g., `https://abc123.ngrok.io`)

5. **Create webhook in Stripe Dashboard**:
   - URL: `https://abc123.ngrok.io/api/payment/webhook`
   - Events: `checkout.session.completed`, `payment_intent.succeeded`

6. **Test with a real payment**:
   - Use Stripe test card: `4242 4242 4242 4242`
   - Complete a test payment
   - Check server logs for webhook events

### Option 3: Manual Testing

1. **Create a test user**:
   ```sql
   INSERT INTO users (email, status) VALUES ('test@example.com', 'active');
   ```

2. **Make a test payment** using Stripe test mode

3. **Manually trigger unlock** (if webhook doesn't work):
   ```sql
   UPDATE users SET has_paid = true WHERE email = 'test@example.com';
   ```

## Verifying Webhook Works

Check your server logs for:

```
✅ Webhook received: checkout.session.completed
   Customer ID: cus_...
   Customer Email: test@example.com
   Payment Status: paid
   ✅ User 123 unlocked successfully
```

## Troubleshooting

### Webhook Not Receiving Events

1. **Check webhook URL is correct**:
   - Production: Must be HTTPS
   - Development: Use Stripe CLI or ngrok

2. **Verify webhook secret**:
   - Must match the secret from Stripe Dashboard
   - Check `.env` file has correct `STRIPE_WEBHOOK_SECRET`

3. **Check server logs**:
   - Look for webhook signature verification errors
   - Check if events are being received

### User Not Found

If webhook can't find user:

1. **Check email matches**:
   ```sql
   SELECT * FROM users WHERE email = 'customer@example.com';
   ```

2. **Check Stripe customer ID**:
   ```sql
   SELECT * FROM users WHERE stripe_customer_id = 'cus_...';
   ```

3. **Manually link user**:
   ```sql
   UPDATE users SET stripe_customer_id = 'cus_...' WHERE email = 'customer@example.com';
   ```

### Signature Verification Failed

1. **Ensure raw body is used**:
   - Webhook route must be registered BEFORE `express.json()` middleware
   - This is already set up in `server/index.js`

2. **Check webhook secret**:
   - Must be the exact secret from Stripe Dashboard
   - No extra spaces or characters

3. **Verify Stripe SDK is installed**:
   ```bash
   npm list stripe
   ```

## Production Checklist

- [ ] Stripe SDK installed (`npm install stripe`)
- [ ] Database migration run (stripe_customer_id field added)
- [ ] Environment variables set (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET)
- [ ] Webhook endpoint created in Stripe Dashboard
- [ ] Webhook URL is HTTPS (required for production)
- [ ] Webhook events selected: `checkout.session.completed`, `payment_intent.succeeded`
- [ ] Webhook signing secret added to `.env`
- [ ] Tested with real payment (use test mode first)
- [ ] Server logs show successful webhook processing
- [ ] Users are being unlocked automatically

## Security Notes

1. **Always verify webhook signatures** - This is done automatically by the code
2. **Use HTTPS in production** - Stripe requires HTTPS for webhooks
3. **Keep webhook secret secure** - Never commit it to version control
4. **Monitor webhook events** - Check Stripe Dashboard for failed deliveries
5. **Handle idempotency** - The code handles duplicate events safely

## Additional Resources

- [Stripe Webhooks Documentation](https://stripe.com/docs/webhooks)
- [Stripe CLI Documentation](https://stripe.com/docs/stripe-cli)
- [Testing Webhooks Locally](https://stripe.com/docs/webhooks/test)

