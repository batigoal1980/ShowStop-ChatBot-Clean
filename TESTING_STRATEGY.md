# Testing Strategy: Test Mode vs Production Mode

## Understanding Stripe Modes

**Important:** Stripe has two separate modes:
- **Test Mode**: Uses test keys (`sk_test_...`) - No real charges
- **Live Mode**: Uses live keys (`sk_live_...`) - Charges real money

**Key Point:** The webhook endpoint URL can be the SAME for both modes. What matters is:
- Which Stripe keys you use (test vs live)
- Which webhook secret you use (test webhook secret vs live webhook secret)

## Recommended Testing Strategy

### Option 1: Test in Test Mode First (Recommended) ✅

**Best practice:** Test everything in test mode first, then switch to live mode.

**Steps:**

1. **Keep using test mode for testing:**
   ```bash
   STRIPE_SECRET_KEY=sk_test_...  # Test key
   STRIPE_WEBHOOK_SECRET=whsec_...  # Test webhook secret
   NODE_ENV=development  # or production (doesn't matter for Stripe)
   FRONTEND_URL=https://your-production-domain.com  # Can use production domain
   ```

2. **Test with production domain:**
   - Your webhook endpoint can be: `https://your-production-domain.com/api/payment/webhook`
   - Create a test webhook in Stripe Dashboard (Test mode)
   - Use test cards: `4242 4242 4242 4242`
   - Verify everything works

3. **When ready, switch to live mode:**
   - Change `STRIPE_SECRET_KEY` to `sk_live_...`
   - Create NEW webhook in Live mode
   - Update `STRIPE_WEBHOOK_SECRET` to live webhook secret
   - Test with a small real payment

**Advantages:**
- ✅ No risk of charging real money during testing
- ✅ Can test all features safely
- ✅ Easy to rollback if issues found
- ✅ Can use production domain URL even in test mode

### Option 2: Test Directly in Production Mode (Not Recommended) ⚠️

**Only do this if:**
- You're 100% confident the code works
- You've tested thoroughly in a staging environment
- You're okay with potential real charges during testing

**Steps:**
1. Set up live mode keys immediately
2. Create production webhook
3. Test with real payments (small amounts)
4. Monitor closely

**Risks:**
- ⚠️ Real charges during testing
- ⚠️ Harder to debug issues
- ⚠️ May need refunds if something goes wrong

## My Recommendation

**Use Option 1:** Test in test mode first, even with production domain.

### Why This Works:

1. **Webhook URL is independent of mode:**
   - Test mode webhook: `https://your-domain.com/api/payment/webhook` (in Test mode dashboard)
   - Live mode webhook: `https://your-domain.com/api/payment/webhook` (in Live mode dashboard)
   - Same URL, different secrets!

2. **You can test the full flow:**
   - Payment creation
   - Webhook processing
   - User unlock
   - All features work the same

3. **Safe to commit and deploy:**
   - Code works the same in both modes
   - Only environment variables change
   - No code changes needed when switching

## Step-by-Step Testing Plan

### Phase 1: Test Mode Testing (Safe)

1. **Commit your code:**
   ```bash
   git add .
   git commit -m "Add paywall data preservation feature"
   git push
   ```

2. **Deploy to production with TEST keys:**
   ```bash
   STRIPE_SECRET_KEY=sk_test_...  # Test key
   STRIPE_WEBHOOK_SECRET=whsec_...  # Test webhook secret (from Test mode)
   FRONTEND_URL=https://your-production-domain.com
   ```

3. **Create test webhook in Stripe:**
   - Go to Stripe Dashboard (Test mode)
   - Create webhook: `https://your-production-domain.com/api/payment/webhook`
   - Copy test webhook secret

4. **Test everything:**
   - Upload videos (test paywall)
   - Create ideas (test paywall)
   - Complete test payment (`4242 4242 4242 4242`)
   - Verify webhook works
   - Verify user unlock works
   - Verify hidden items appear after payment

5. **Verify server logs:**
   ```
   ✅ Stripe initialized in TEST mode (safe for development)
   ```

### Phase 2: Switch to Live Mode (When Ready)

1. **Get live keys:**
   - Stripe Dashboard → Live mode
   - Copy live secret key
   - Create live webhook endpoint
   - Copy live webhook secret

2. **Update environment variables:**
   ```bash
   STRIPE_SECRET_KEY=sk_live_...  # Live key
   STRIPE_WEBHOOK_SECRET=whsec_...  # Live webhook secret
   ```

3. **Redeploy** (or just update env vars - no code change needed)

4. **Test with small real payment:**
   - Complete a real payment
   - Verify everything works
   - Monitor closely

5. **Verify server logs:**
   ```
   ⚠️ Stripe initialized in LIVE mode (will charge real money!)
   ```

## Code Changes vs Environment Variables

**What needs code changes:**
- ✅ Feature implementation (paywall, hidden items, etc.)
- ✅ Database schema changes
- ✅ API endpoints

**What only needs environment variables:**
- ✅ Stripe keys (test vs live)
- ✅ Webhook secrets (test vs live)
- ✅ Frontend URL (can be same for both)

**Key Insight:** Your code doesn't care if it's test or live mode - it just uses whatever keys you provide!

## Final Answer

**Yes, commit the code and test in test mode first**, even with production domain:

1. ✅ Commit and deploy code
2. ✅ Use test Stripe keys initially
3. ✅ Test everything thoroughly
4. ✅ When confident, switch to live keys
5. ✅ No code changes needed - just environment variables

This is the safest approach!

