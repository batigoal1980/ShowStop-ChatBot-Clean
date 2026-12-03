# Stripe Webhook Local Development Setup

## Quick Setup

1. **Start Stripe CLI listener:**
   ```bash
   stripe listen --forward-to localhost:5001/api/payment/webhook
   ```

2. **Copy the webhook signing secret** from the CLI output:
   ```
   Your webhook signing secret is whsec_xxxxxxxxxxxxx
   ```

3. **Add to your `.env` file:**
   ```bash
   STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxx
   ```

4. **Restart your server**

5. **Test the webhook endpoint:**
   ```bash
   # Visit in browser:
   http://localhost:5001/api/payment/webhook/test
   
   # Or trigger a test event:
   stripe trigger checkout.session.completed
   ```

## Troubleshooting

### Webhook Not Receiving Events

1. **Check webhook secret is set:**
   - Visit: `http://localhost:5001/api/payment/webhook/test`
   - Should show: `webhookSecret: ✅ Configured`

2. **Verify Stripe CLI is running:**
   - Make sure `stripe listen` is running in a terminal
   - Should show: `Ready! You are using Stripe API Version...`

3. **Check server logs:**
   - When webhook is received, you should see:
     ```
     📥 Webhook endpoint hit
     🔔 Webhook request received
     ✅ Webhook signature verified: checkout.session.completed
     ```

4. **Test with Stripe CLI:**
   ```bash
   stripe trigger checkout.session.completed
   ```
   - This sends a test event to your local webhook
   - Check your server logs for the event

### Common Issues

**Issue: "Webhook secret not configured"**
- **Solution:** Make sure `STRIPE_WEBHOOK_SECRET` is in your `.env` file
- Use the secret from `stripe listen` output (starts with `whsec_`)

**Issue: "Webhook signature verification failed"**
- **Solution:** Make sure you're using the correct webhook secret
- The secret from `stripe listen` is different from production webhook secrets
- Restart your server after updating `.env`

**Issue: No events showing in Stripe CLI**
- **Solution:** Make sure you're completing actual checkout sessions
- Or use `stripe trigger` to send test events

## Testing

### Test Webhook Endpoint
```bash
curl http://localhost:5001/api/payment/webhook/test
```

### Trigger Test Events
```bash
# Test checkout completion
stripe trigger checkout.session.completed

# Test subscription creation
stripe trigger customer.subscription.created

# Test payment intent
stripe trigger payment_intent.succeeded
```

## Production Setup

For production, you'll need to:
1. Set up a webhook endpoint in Stripe Dashboard
2. Use the production webhook secret (different from local)
3. Update `STRIPE_WEBHOOK_SECRET` in your production environment

