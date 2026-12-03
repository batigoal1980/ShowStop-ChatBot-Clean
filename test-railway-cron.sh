#!/bin/bash
# Test Railway Cron Job Setup

echo "🔍 Testing Railway Cron Job Setup"
echo "=================================="

# Get Railway status and domain
echo "1. Getting Railway project info..."
railway status

echo ""
echo "2. Testing if cron scheduler is running..."

# Get the domain from Railway status
DOMAIN=$(railway status --json 2>/dev/null | jq -r '.deployments[0].url' 2>/dev/null || echo "")

if [ -z "$DOMAIN" ]; then
    echo "❌ Could not get Railway domain automatically"
    echo "💡 Manual check:"
    echo "   1. Run: railway status"
    echo "   2. Copy the URL" 
    echo "   3. Test: curl https://YOUR-URL/api/health"
    exit 1
fi

echo "🌐 Found domain: $DOMAIN"
echo ""

# Test main health endpoint
echo "3. Testing main app health..."
curl -s "$DOMAIN/api/health" | jq . 2>/dev/null || echo "❌ Main health check failed"

echo ""
echo ""

# Test cron health (if running on different port)
echo "4. Testing cron scheduler health..."
curl -s "$DOMAIN/health" | jq . 2>/dev/null || echo "❌ Cron health check failed"

echo ""
echo ""

echo "5. Manual trigger test (optional)..."
echo "To manually trigger copy clustering:"
echo "curl -X POST $DOMAIN/trigger"

echo ""
echo "✅ Verification complete!"
echo ""
echo "📊 Next automatic run: Today at 4:15 PM PST"
echo "🎯 Will process: All active accounts without cache"

