# Testing Stripe Webhooks Locally

## Step 1: Install Stripe CLI

### Option A: Using Homebrew (macOS)
```bash
brew install stripe/stripe-cli/stripe
```

### Option B: Direct Download
1. Visit: https://stripe.com/docs/stripe-cli
2. Download the macOS version
3. Extract and move to `/usr/local/bin/` or add to your PATH

## Step 2: Login to Stripe

```bash
stripe login
```

This will open a browser window to authenticate with your Stripe account.

## Step 3: Start Your Server

Make sure your server is running:
```bash
npm run dev
```

Your server should be running on `http://localhost:5001`

## Step 4: Forward Webhooks to Local Server

In a **new terminal window**, run:

```bash
stripe listen --forward-to localhost:5001/api/payment/webhook
```

You'll see output like:
```
> Ready! Your webhook signing secret is whsec_xxxxxxxxxxxxx (^C to quit)
```

**Important:** Copy the webhook signing secret (starts with `whsec_`)

## Step 5: Add Webhook Secret to .env

Add the webhook secret to your `.env` file:

```bash
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxx
```

Then restart your server (if needed) to load the new environment variable.

## Step 6: Trigger Test Events

In **another terminal window**, trigger test events:

```bash
# Test checkout completion
stripe trigger checkout.session.completed

# Test payment intent success
stripe trigger payment_intent.succeeded
```

## Step 7: Watch Your Server Logs

You should see webhook events in your server console:

```
✅ Webhook received: checkout.session.completed
💳 Processing checkout.session.completed: cs_test_...
   Customer ID: cus_...
   Customer Email: test@example.com
   Payment Status: paid
   ✅ User <user_id> unlocked successfully
```

## Troubleshooting

### Webhook not received?
- Make sure `stripe listen` is running
- Check that the webhook secret is set in `.env`
- Verify server is running on port 5001
- Check server logs for errors

### "Webhook signature verification failed"?
- Make sure `STRIPE_WEBHOOK_SECRET` matches the secret from `stripe listen`
- Restart your server after adding the secret

### "User not found"?
- The webhook tries to find users by email or Stripe customer ID
- Make sure you have a test user with a matching email
- Or manually link a user: `UPDATE users SET stripe_customer_id = 'cus_...' WHERE id = <user_id>;`

## Testing with Real Payment Flow

1. Create a test checkout session in your app
2. Complete the payment using Stripe test card: `4242 4242 4242 4242`
3. The webhook will automatically fire and unlock the user

## Quick Test Script

Run the setup checker:
```bash
./scripts/test-stripe-webhook.sh
```




