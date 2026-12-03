#!/bin/bash

# Test Stripe Webhook Locally
# This script helps you set up and test Stripe webhooks locally

echo "🔧 Stripe Webhook Local Testing Setup"
echo "======================================"
echo ""

# Check if Stripe CLI is installed
if ! command -v stripe &> /dev/null; then
    echo "❌ Stripe CLI is not installed"
    echo ""
    echo "📦 Install Stripe CLI:"
    echo "   macOS: brew install stripe/stripe-cli/stripe"
    echo "   Or download from: https://stripe.com/docs/stripe-cli"
    echo ""
    echo "   After installation, run this script again."
    exit 1
fi

echo "✅ Stripe CLI is installed"
echo ""

# Check if user is logged in
if ! stripe config --list &> /dev/null; then
    echo "⚠️  Not logged in to Stripe"
    echo ""
    echo "🔐 Login to Stripe:"
    echo "   stripe login"
    echo ""
    echo "   This will open a browser to authenticate."
    echo "   After logging in, run this script again."
    exit 1
fi

echo "✅ Logged in to Stripe"
echo ""

# Check if server is running
if ! curl -s http://localhost:5001/api/payment/verify > /dev/null 2>&1; then
    echo "⚠️  Server doesn't appear to be running on port 5001"
    echo ""
    echo "🚀 Start your server:"
    echo "   npm run dev"
    echo ""
    echo "   Then run this script again."
    exit 1
fi

echo "✅ Server is running on port 5001"
echo ""

# Check if webhook secret is set
if [ -z "$STRIPE_WEBHOOK_SECRET" ]; then
    echo "⚠️  STRIPE_WEBHOOK_SECRET not set in environment"
    echo ""
    echo "📝 You'll get the webhook secret when you run:"
    echo "   stripe listen --forward-to localhost:5001/api/payment/webhook"
    echo ""
fi

echo ""
echo "🎯 Next Steps:"
echo "=============="
echo ""
echo "1. In a NEW terminal, start webhook forwarding:"
echo "   stripe listen --forward-to localhost:5001/api/payment/webhook"
echo ""
echo "2. Copy the webhook signing secret (starts with whsec_)"
echo "   Add it to your .env file:"
echo "   STRIPE_WEBHOOK_SECRET=whsec_..."
echo ""
echo "3. In another terminal, trigger test events:"
echo "   stripe trigger checkout.session.completed"
echo "   stripe trigger payment_intent.succeeded"
echo ""
echo "4. Watch your server logs for webhook events!"
echo ""




