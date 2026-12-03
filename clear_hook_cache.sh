#!/bin/bash

# Clear Hook Analysis Cache Script
# This script clears all hook analysis cache entries for the specified account

ACCOUNT_ID="${1:-act_1000000000000002}"
API_URL="http://localhost:5001/api/cache/clear"

echo "🧹 Clearing hook analysis cache for account: $ACCOUNT_ID"
echo ""

# Clear hook_analysis cache
echo "📦 Clearing hook_analysis cache..."
curl -X DELETE "$API_URL" \
  -H "Content-Type: application/json" \
  -d "{\"accountId\": \"$ACCOUNT_ID\", \"analysisType\": \"hook_analysis\"}" \
  2>/dev/null | jq '.'

echo ""
echo "📦 Clearing copy_analysis cache..."
curl -X DELETE "$API_URL" \
  -H "Content-Type: application/json" \
  -d "{\"accountId\": \"$ACCOUNT_ID\", \"analysisType\": \"copy_analysis\"}" \
  2>/dev/null | jq '.'

echo ""
echo "📦 Clearing product_analysis cache..."
curl -X DELETE "$API_URL" \
  -H "Content-Type: application/json" \
  -d "{\"accountId\": \"$ACCOUNT_ID\", \"analysisType\": \"product_analysis\"}" \
  2>/dev/null | jq '.'

echo ""
echo "📦 Clearing ad_type_analysis caches (all metrics)..."
for metric in roas revenue spend ctr cpa; do
  echo "  - ad_type_analysis_${metric}..."
  curl -X DELETE "$API_URL" \
    -H "Content-Type: application/json" \
    -d "{\"accountId\": \"$ACCOUNT_ID\", \"analysisType\": \"ad_type_analysis_${metric}\"}" \
    2>/dev/null | jq -r '.message'
done

echo ""
echo "✅ Cache clearing complete!"
