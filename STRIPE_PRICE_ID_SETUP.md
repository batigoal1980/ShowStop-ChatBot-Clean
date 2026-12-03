# Stripe Price ID Setup Guide

To ensure your programmatic checkout uses the same price and product details as your Stripe Buy Button, you need to set the `STRIPE_PRICE_ID` environment variable.

## Method 1: Use the Helper Endpoint (Recommended)

1. Start your server
2. Visit: `http://localhost:5001/api/payment/get-price-id`
3. The endpoint will try to automatically find your price ID from your payment link
4. Copy the `priceId` from the response
5. Add it to your `.env` file:
   ```bash
   STRIPE_PRICE_ID=price_xxxxxxxxxxxxx
   ```

## Method 2: Find Price ID from Stripe Dashboard

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Navigate to **Products** → Find your "ShowStop Premium" product
3. Click on the product
4. Under **Pricing**, you'll see your price(s)
5. Copy the **Price ID** (starts with `price_`)
6. Add it to your `.env` file:
   ```bash
   STRIPE_PRICE_ID=price_xxxxxxxxxxxxx
   ```

## Method 3: Find Price ID from Payment Link

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Navigate to **Products** → **Payment links**
3. Find your payment link: `https://buy.stripe.com/00weVcekS5OS33101X5c402`
4. Click on it to view details
5. The price ID will be shown in the link configuration
6. Add it to your `.env` file:
   ```bash
   STRIPE_PRICE_ID=price_xxxxxxxxxxxxx
   ```

## Verification

After setting `STRIPE_PRICE_ID`, restart your server and test the checkout. The programmatic checkout will now use the exact same price and product configuration as your Buy Button.

## Fallback

If `STRIPE_PRICE_ID` is not set, the system will:
1. Try to automatically retrieve it from your payment link
2. If that fails, use the fallback `price_data` configuration (currently set to $29/month)

**Note**: The fallback price_data might not match your Buy Button exactly. It's recommended to set `STRIPE_PRICE_ID` for consistency.

## Environment Variables

Add to your `.env` file:

```bash
# Stripe Price ID (from your Buy Button/Payment Link)
STRIPE_PRICE_ID=price_xxxxxxxxxxxxx

# Optional: Payment Link ID (for automatic price retrieval)
STRIPE_PAYMENT_LINK_ID=00weVcekS5OS33101X5c402
```

