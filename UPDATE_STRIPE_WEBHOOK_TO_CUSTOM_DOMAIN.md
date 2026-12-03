# Update Stripe Webhook to Custom Domain

## Overview
Update your Stripe webhook endpoint from the old Railway domain to your new custom domain `app.showstop.ai`.

## Step 1: Update Webhook Endpoint in Stripe Dashboard

### For Live Mode (Production):

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. **Make sure you're in Live mode** (toggle in top right should say "Live mode")
3. Navigate to **Developers** → **Webhooks**
4. Find your existing webhook endpoint (likely pointing to `showstopchat.up.railway.app` or `y82avdbf.up.railway.app`)
5. Click on the webhook endpoint to edit it
6. Update the endpoint URL to:
   ```
   https://app.showstop.ai/api/payment/webhook
   ```
7. Click **Save** or **Update endpoint**

### Important Notes:
- ⚠️ **The webhook secret will change!** When you update the endpoint URL, Stripe generates a new signing secret
- You'll need to update `STRIPE_WEBHOOK_SECRET` in Railway with the new secret

## Step 2: Get New Webhook Signing Secret

1. After updating the endpoint URL, click on the webhook endpoint again
2. In the **Signing secret** section, click **Reveal**
3. Copy the new secret (starts with `whsec_`)
4. This is your new production webhook secret

## Step 3: Update Environment Variable in Railway

1. Go to your Railway project dashboard
2. Select your service
3. Go to **Variables** tab
4. Find `STRIPE_WEBHOOK_SECRET`
5. Update it with the new secret from Step 2
6. Railway will automatically redeploy

## Step 4: Verify Webhook is Working

1. In Stripe Dashboard, go to your webhook endpoint
2. Click **Send test webhook**
3. Select `checkout.session.completed`
4. Check Railway logs to see if webhook was received:
   ```
   ✅ Webhook received: checkout.session.completed
   💳 Processing checkout.session.completed: ...
   ```

## Step 5: Test with Real Payment (Optional but Recommended)

1. Make a test payment using your payment link
2. Check Railway logs for webhook processing
3. Verify the payment was processed correctly

## For Test Mode (Development):

If you also have a test mode webhook, update it similarly:

1. Toggle to **Test mode** in Stripe Dashboard
2. Navigate to **Developers** → **Webhooks**
3. Update the test webhook endpoint to:
   ```
   https://app.showstop.ai/api/payment/webhook
   ```
4. Get the new test webhook secret
5. Update your local `.env` file with the new test secret (if using Stripe CLI locally)

## Important: Keep Old Webhook Active Temporarily

⚠️ **Best Practice**: Don't delete the old webhook endpoint immediately. Keep both active for a few days to ensure:
- All pending webhooks are delivered
- No payments are missed during the transition
- You can verify the new webhook is working correctly

After confirming everything works (1-2 days), you can delete the old webhook endpoint.

## Troubleshooting

### Webhook not received after update?

1. **Check Railway logs** for errors
2. **Verify webhook URL** is correct: `https://app.showstop.ai/api/payment/webhook`
3. **Check environment variable** `STRIPE_WEBHOOK_SECRET` is updated in Railway
4. **Verify SSL certificate** is valid (should be ✅ after previous fix)
5. **Test endpoint directly**:
   ```bash
   curl https://app.showstop.ai/api/payment/webhook
   # Should return 400 (expected - needs Stripe signature)
   ```

### "Webhook signature verification failed" error?

- This means the `STRIPE_WEBHOOK_SECRET` in Railway doesn't match the new secret
- Go back to Step 2 and Step 3 to update the secret

### Old webhook still receiving events?

- This is normal during transition
- Stripe may send events to both endpoints temporarily
- After confirming new webhook works, delete the old one

## Step 6: Update Environment Variables (Optional but Recommended)

Update `APP_URL` in Railway to use the new custom domain:

1. Go to Railway → Your Service → Variables
2. Add or update:
   ```bash
   APP_URL=https://app.showstop.ai
   ```
3. This is used for email links and redirects

## Step 7: Update Code References (Already Done ✅)

The following files have been updated to use the new custom domain:
- ✅ `chrome-extension/manifest.json` - Updated host permissions
- ✅ `chrome-extension/popup.js` - Updated all API URLs
- ✅ `server/routes/trendSpotter.js` - Updated fallback URLs in emails

**Note**: You'll need to rebuild and redeploy the Chrome extension with the updated URLs.

## Next Steps

After updating the webhook:
1. ✅ Test webhook delivery with Stripe Dashboard test webhook
2. ✅ Monitor Railway logs for the next few payments
3. ✅ Update Chrome extension (rebuild and submit new version)
4. ✅ Set `APP_URL` environment variable in Railway
5. ✅ Delete old webhook endpoint after confirming everything works (1-2 days)

