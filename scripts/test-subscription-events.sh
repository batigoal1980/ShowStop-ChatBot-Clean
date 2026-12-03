#!/bin/bash

# Test Stripe Subscription Events Locally
# This script helps test subscription creation and cancellation with grace period

echo "🧪 Testing Stripe Subscription Events"
echo "====================================="
echo ""

# Check if Stripe CLI is installed
if ! command -v stripe &> /dev/null; then
    echo "❌ Stripe CLI is not installed"
    echo "   Install: brew install stripe/stripe-cli/stripe"
    exit 1
fi

echo "✅ Stripe CLI is installed"
echo ""

# Check if server is running
if ! curl -s http://localhost:5001/api/payment/verify > /dev/null 2>&1; then
    echo "⚠️  Server doesn't appear to be running on port 5001"
    echo "   Start your server: npm run dev"
    exit 1
fi

echo "✅ Server is running on port 5001"
echo ""

echo "📋 Available test events:"
echo ""
echo "1. Test subscription creation:"
echo "   stripe trigger customer.subscription.created"
echo ""
echo "2. Test subscription update:"
echo "   stripe trigger customer.subscription.updated"
echo ""
echo "3. Test subscription cancellation:"
echo "   stripe trigger customer.subscription.deleted"
echo ""
echo "4. Test checkout completion (one-time payment):"
echo "   stripe trigger checkout.session.completed"
echo ""

echo "💡 Tips:"
echo "   - Watch your server logs to see webhook processing"
echo "   - Check database: SELECT id, email, has_paid, next_billing_date FROM users WHERE email = 'user@example.com';"
echo ""




