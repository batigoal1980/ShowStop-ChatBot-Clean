# Stripe Test Mode Setup for Local Development

## The Issue

If you see this error:
> "Your card was declined. Your request was in live mode, but used a known test card."

This means you're using a **live Stripe key** (`sk_live_...`) with **test cards** (like `4242 4242 4242 4242`).

## Solution: Use Test Keys for Development

### Step 1: Get Your Test Keys

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Make sure you're in **Test mode** (toggle in the top right)
3. Go to **Developers** → **API keys**
4. Copy your **Test secret key** (starts with `sk_test_...`)

### Step 2: Update Your .env File

Replace your live key with the test key:

```bash
# For LOCAL DEVELOPMENT - Use TEST keys
STRIPE_SECRET_KEY=sk_test_...  # Your TEST secret key (starts with sk_test_)

# For PRODUCTION - Use LIVE keys
# STRIPE_SECRET_KEY=sk_live_...  # Your LIVE secret key (starts with sk_live_)
```

### Step 3: Get Test Mode Price ID (Optional)

If you want to use the same price configuration:

1. In Stripe Dashboard (Test mode), go to **Products**
2. Find your product or create a test product
3. Copy the **Price ID** (starts with `price_...`)
4. Add to `.env`:
   ```bash
   STRIPE_PRICE_ID=price_test_...  # Test mode price ID
   ```

### Step 4: Restart Your Server

After updating `.env`, restart your server to load the new keys.

## Test Cards

With test keys, you can use these test cards:

**Success:**
- `4242 4242 4242 4242` - Visa
- `5555 5555 5555 4444` - Mastercard
- `3782 822463 10005` - American Express

**Decline:**
- `4000 0000 0000 0002` - Card declined
- `4000 0000 0000 9995` - Insufficient funds

**3D Secure:**
- `4000 0027 6000 3184` - Requires authentication

**Use any:**
- Expiry: Any future date (e.g., 12/34)
- CVC: Any 3 digits (e.g., 123)
- ZIP: Any 5 digits (e.g., 12345)

## Switching Between Test and Live

### For Local Development:
```bash
STRIPE_SECRET_KEY=sk_test_...
NODE_ENV=development
```

### For Production:
```bash
STRIPE_SECRET_KEY=sk_live_...
NODE_ENV=production
```

## Important Notes

1. **Test keys** (`sk_test_...`) work with test cards and don't charge real money
2. **Live keys** (`sk_live_...`) work with real cards and charge real money
3. **Never commit live keys** to version control
4. **Use test keys** for all local development and testing
5. **Only use live keys** in production environment

## Verify You're Using Test Mode

You can check which mode you're in by looking at your server logs when creating a checkout session. Test mode sessions will have IDs starting with `cs_test_`, while live mode sessions start with `cs_live_`.

