# Testing Webhook Through Payment Page

## Quick Test Steps

1. **Make sure Stripe CLI is running:**
   ```bash
   stripe listen --forward-to localhost:5001/api/payment/webhook
   ```

2. **Make sure webhook secret is in `.env`:**
   ```bash
   STRIPE_WEBHOOK_SECRET=whsec_...  # From Stripe CLI output
   ```

3. **Restart your server** (to load the webhook secret)

4. **Go to payment page:**
   - Navigate to: `http://localhost:3000/payment`
   - Or click "Subscribe Now" from Trend Spotter

5. **Complete a test payment:**
   - Click "Subscribe Now - $30/month"
   - Use Stripe test card: `4242 4242 4242 4242`
   - Any future expiry date (e.g., 12/34)
   - Any CVC (e.g., 123)
   - Any ZIP code (e.g., 12345)

6. **After payment:**
   - You'll be redirected back to `/trend-spotter?payment=success`
   - The page will automatically verify your payment
   - You should see a success message

## Monitor Webhook Events

### Option 1: Check Server Logs
Watch your server terminal for webhook events:
```
📥 Webhook endpoint hit
🔔 Webhook request received
✅ Webhook signature verified: checkout.session.completed
💳 Processing checkout.session.completed: cs_...
✅ User X unlocked successfully
```

### Option 2: Check Webhook Events Endpoint
Visit: `http://localhost:5001/api/payment/webhook-events`

This shows recent webhook events (last 50):
```json
{
  "success": true,
  "events": [
    {
      "type": "checkout.session.completed",
      "id": "evt_...",
      "timestamp": "2025-01-01T12:00:00.000Z",
      "data": {
        "customer": "cus_...",
        "customer_email": "user@example.com",
        "payment_status": "paid",
        "metadata": {
          "user_id": "123",
          "user_email": "user@example.com"
        }
      }
    }
  ]
}
```

### Option 3: Stripe CLI Output
The Stripe CLI will show events as they're received:
```
2025-01-01 12:00:00   --> checkout.session.completed [evt_...]
2025-01-01 12:00:00  <--  [200] POST http://localhost:5001/api/payment/webhook [evt_...]
```

## What Happens After Payment

1. **Stripe processes payment** → Creates checkout session
2. **Stripe sends webhook** → `checkout.session.completed` event
3. **Your server receives webhook** → Verifies signature
4. **Webhook handler processes** → Links payment to user, unlocks account
5. **You're redirected back** → `/trend-spotter?payment=success`
6. **Page auto-verifies** → Checks payment status, shows success

## Troubleshooting

### No webhook events in logs?
- Check Stripe CLI is running
- Check `STRIPE_WEBHOOK_SECRET` is set correctly
- Check server logs for errors
- Try: `stripe trigger checkout.session.completed`

### Payment completed but not verified?
- Check webhook events: `http://localhost:5001/api/payment/webhook-events`
- Check server logs for webhook processing errors
- Wait a few seconds (webhook may be delayed)
- Click "I've Completed Payment - Verify Now" button

### Webhook signature verification failed?
- Make sure `STRIPE_WEBHOOK_SECRET` matches the secret from `stripe listen`
- Restart server after updating `.env`
- Check you're using the correct Stripe mode (test vs live)

## Test Cards

Use these Stripe test cards:

**Success:**
- `4242 4242 4242 4242` - Visa
- `5555 5555 5555 4444` - Mastercard

**Decline:**
- `4000 0000 0000 0002` - Card declined
- `4000 0000 0000 9995` - Insufficient funds

**3D Secure:**
- `4000 0027 6000 3184` - Requires authentication

