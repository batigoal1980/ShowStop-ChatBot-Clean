# Production Deployment Checklist

Use this checklist to ensure everything is ready for production.

## Pre-Deployment Checklist

### Environment Variables
- [ ] `STRIPE_SECRET_KEY` = `sk_live_...` (NOT `sk_test_...`)
- [ ] `STRIPE_WEBHOOK_SECRET` = Production webhook secret from Stripe Dashboard (Live mode)
- [ ] `NODE_ENV` = `production`
- [ ] `FRONTEND_URL` = Your production domain (e.g., `https://yourdomain.com`)
- [ ] `CORS_ORIGIN` = Your production domain
- [ ] `JWT_SECRET` = Strong, unique secret (not the example value)
- [ ] All other required variables set (DATABASE_URL, API keys, etc.)

### Stripe Configuration
- [ ] Stripe account is in **Live mode** (toggle in top right of Stripe Dashboard)
- [ ] Webhook endpoint created in Stripe Dashboard (Live mode)
  - URL: `https://your-production-domain.com/api/payment/webhook`
  - Events selected:
    - ✅ `checkout.session.completed`
    - ✅ `customer.subscription.created`
    - ✅ `customer.subscription.updated`
    - ✅ `customer.subscription.deleted`
- [ ] Webhook signing secret copied and added to environment variables
- [ ] Test webhook sent from Stripe Dashboard and verified in server logs

### Code Verification
- [ ] No hardcoded test keys or URLs
- [ ] No test email mappings or bypasses
- [ ] All `localhost:3000` references use `FRONTEND_URL` env var
- [ ] Payment redirect URLs point to production domain

### Security
- [ ] HTTPS enabled (required for Stripe)
- [ ] Environment variables stored securely (not in code)
- [ ] Database credentials are secure
- [ ] CORS configured for production domain only

## Deployment Steps

1. [ ] Set all environment variables in your deployment platform
2. [ ] Deploy code to production
3. [ ] Verify server starts successfully (check logs)
4. [ ] Verify Stripe initialized in LIVE mode (check logs)
5. [ ] Test webhook endpoint (use Stripe Dashboard test webhook)
6. [ ] Test payment flow with a small test payment
7. [ ] Verify user unlock after payment
8. [ ] Test subscription cancellation
9. [ ] Monitor first few real payments closely

## Post-Deployment Verification

### Server Logs Should Show:
```
✅ Stripe initialized in LIVE mode (will charge real money!)
✅ Server started on port 5001
✅ Database connection successful
```

### Test Payment Flow:
1. [ ] User clicks "Subscribe Now"
2. [ ] Redirects to Stripe Checkout
3. [ ] Payment completes successfully
4. [ ] Redirects back to app with `?payment=success`
5. [ ] User sees "Payment verified! Your subscription is now active."
6. [ ] User has access (can use paid features)
7. [ ] Subscription status shows as "Active"

### Webhook Verification:
1. [ ] Go to Stripe Dashboard → Webhooks → Your endpoint
2. [ ] Check "Recent events" tab
3. [ ] Verify `checkout.session.completed` event was received
4. [ ] Verify event shows green checkmark (success)
5. [ ] Check server logs for webhook processing messages

## Monitoring Setup

- [ ] Set up alerts for webhook failures (optional but recommended)
- [ ] Monitor Stripe Dashboard for failed payments
- [ ] Set up email notifications in Stripe for important events
- [ ] Document any custom configurations

## Rollback Plan

If issues occur:
1. [ ] Switch back to test mode (change `STRIPE_SECRET_KEY` to test key)
2. [ ] Update webhook to use test secret
3. [ ] Redeploy
4. [ ] Process refunds if needed (via Stripe Dashboard)

## Quick Reference

### Get Live Stripe Keys:
1. Stripe Dashboard → Developers → API keys
2. Make sure you're in **Live mode**
3. Copy Secret key (`sk_live_...`)

### Get Webhook Secret:
1. Stripe Dashboard → Developers → Webhooks
2. Click on your webhook endpoint
3. Click "Reveal" in Signing secret section
4. Copy secret (`whsec_...`)

### Test Webhook:
1. Stripe Dashboard → Webhooks → Your endpoint
2. Click "Send test webhook"
3. Select `checkout.session.completed`
4. Check server logs for success

## Support

If you encounter issues:
1. Check server logs for error messages
2. Check Stripe Dashboard → Webhooks → Recent events
3. Verify all environment variables are set correctly
4. Test webhook endpoint manually

---

**Ready for production?** ✅ Complete all items above, then deploy!

