#!/bin/bash
# Setup daily copy theme clustering cron job

# Get the absolute path to the project
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Create log directory
mkdir -p "$PROJECT_DIR/logs"

# Create the cron job entry
CRON_COMMAND="15 16 * * * cd $PROJECT_DIR && /usr/local/bin/node scripts/batch-copy-theme-clustering.js --skip-cache --parallel=4 >> logs/copy-clustering-\$(date +\\%Y\\%m\\%d).log 2>&1"

echo "Setting up cron job for daily copy theme clustering..."
echo "Command: $CRON_COMMAND"
echo ""

# Add to crontab
(crontab -l 2>/dev/null; echo "$CRON_COMMAND") | crontab -

echo "✅ Cron job added successfully!"
echo ""
echo "The script will run daily at 4:15 PM PST and log output to:"
echo "$PROJECT_DIR/logs/copy-clustering-YYYYMMDD.log"
echo ""
echo "To view current cron jobs: crontab -l"
echo "To remove this job: crontab -e (then delete the line)"
echo ""
echo "⚠️  Note: This only works when your Mac is awake and running."
echo "   For 100% reliability, use GitHub Actions or Railway cron instead."

