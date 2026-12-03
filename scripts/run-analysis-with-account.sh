#!/bin/bash

# Example script to run dashboard analysis with different account IDs
# Usage: ./scripts/run-analysis-with-account.sh [account_id]

ACCOUNT_ID=${1:-"act_1000000000000004"}

echo "🔍 Running dashboard analysis for account: $ACCOUNT_ID"
echo "📊 Starting analysis..."

cd "$(dirname "$0")/.."
node scripts/analyze-dashboard-metrics.js "$ACCOUNT_ID"

echo "✅ Analysis complete for account: $ACCOUNT_ID"
