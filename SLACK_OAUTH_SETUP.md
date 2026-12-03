# Slack OAuth Setup Guide

This guide explains how to set up a distributed Slack app using OAuth, allowing each client to install the app and receive notifications in their own Slack channels.

## Overview

With OAuth-based Slack integration:
- ✅ Each client installs the app once via a simple link
- ✅ Notifications go to each client's chosen Slack channel
- ✅ No manual webhook URL sharing required
- ✅ Supports multiple clients simultaneously

## Step 1: Create a Slack App

1. Go to https://api.slack.com/apps
2. Click **"Create New App"**
3. Choose **"From scratch"**
4. Enter app name (e.g., "ShowStop Trend Notifications")
5. Select your workspace
6. Click **"Create App"**

## Step 2: Configure OAuth & Permissions

1. In your app settings, go to **"OAuth & Permissions"** (left sidebar)
2. Scroll to **"Redirect URLs"**
3. Add your redirect URL:
   - **Development**: `http://localhost:5001/api/slack/callback`
   - **Production**: `https://app.showstop.ai/api/slack/callback` (or your backend URL)
4. Click **"Add New Redirect URL"** then **"Save URLs"**

## Step 3: Enable Incoming Webhooks

1. In your app settings, go to **"Incoming Webhooks"** (left sidebar)
2. Toggle **"Activate Incoming Webhooks"** to **ON**

## Step 4: OAuth Scopes

**Important**: Even though "Incoming Webhooks" is enabled in Step 3, you still need to ensure the scope is available for OAuth requests.

1. Still in **"OAuth & Permissions"**, scroll to **"Scopes"**
2. Under **"Bot Token Scopes"**, you don't need to add anything manually
3. The `incoming-webhook` scope is automatically available when "Incoming Webhooks" is enabled
4. The scope will be requested in the OAuth URL (handled automatically by the code)

**Note**: The scope name is `incoming-webhook` (singular, with hyphen). It's automatically included in the OAuth request when "Incoming Webhooks" is enabled in your app settings.

## Step 5: Get Your Credentials

1. In **"OAuth & Permissions"**, scroll to the top
2. Copy these values:
   - **Client ID** (starts with numbers, e.g., `1234567890.1234567890123`)
   - **Client Secret** (starts with letters, e.g., `xoxb-...`)

## Step 6: Configure Environment Variables

Add these to your `.env` file:

```bash
# Slack OAuth Configuration
SLACK_CLIENT_ID=your_client_id_here
SLACK_CLIENT_SECRET=your_client_secret_here
SLACK_REDIRECT_URI=https://app.showstop.ai/api/slack/callback

# Optional: Global webhook URL (fallback if user hasn't installed app)
# SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
```

**Note**: The `SLACK_REDIRECT_URI` should match the redirect URL you added in Step 2.

## Step 7: Run Database Migration

Run the migration to add the `slack_webhook_url` column to the users table:

```bash
# Option 1: Using psql
psql $DATABASE_URL -f scripts/add-slack-webhook-to-users.sql

# Option 2: Using node
node -e "const {Pool} = require('pg'); const pool = new Pool({connectionString: process.env.DATABASE_URL, ssl: {rejectUnauthorized: false}}); pool.query(require('fs').readFileSync('scripts/add-slack-webhook-to-users.sql', 'utf8')).then(() => {console.log('✅ Migration complete'); process.exit(0);}).catch(e => {console.error(e); process.exit(1);});"
```

## Step 8: Test the Installation

### Option A: When Logged In (Recommended)

1. Start your server and **log in to your app**
2. Navigate to: `http://localhost:5001/api/slack/install`
   - The system will automatically detect your user ID from your session
3. You'll be redirected to Slack to authorize the app
4. Select the channel where you want notifications
5. Click **"Allow"**
6. You'll be redirected back to your app with a success message

### Option B: Manual User ID (For Testing)

If you're not logged in, you can provide the user ID manually:

1. Find your user ID:
   - Check your database: `SELECT id, email FROM users WHERE email = 'your-email@example.com';`
   - Or check the browser console after logging in (user object contains `id`)
2. Navigate to: `http://localhost:5001/api/slack/install?userId=YOUR_USER_ID`
3. Follow steps 3-6 above

**What is userId?**
- `userId` is the unique numeric ID from the `users` table in your database
- It's automatically retrieved from your login session when you're authenticated
- Each user has their own ID (e.g., 1, 2, 3, etc.)

## How It Works

### For Clients (End Users)

1. **Install the app**: Click the install link (provided by you or in your app's settings page)
2. **Authorize**: Grant permissions in Slack
3. **Select channel**: Choose which Slack channel receives notifications
4. **Done**: Notifications will automatically go to their channel

### For Developers

- When a trend is created, the system:
  1. Looks up the user's `slack_webhook_url` from the database
  2. If found, sends notification to that webhook
  3. If not found, falls back to `SLACK_WEBHOOK_URL` (if configured)
  4. If neither exists, notification is skipped (logged but not sent)

## API Endpoints

### Install Slack App
```
GET /api/slack/install
```
Redirects user to Slack OAuth page. Automatically gets `userId` from authenticated session.

**Alternative (for testing without login):**
```
GET /api/slack/install?userId=123
```

### OAuth Callback
```
GET /api/slack/callback?code=...&state=...
```
Handled automatically by Slack. Stores webhook URL in database.

### Check Status
```
GET /api/slack/status
```
Returns whether the authenticated user has Slack configured.

**Alternative (for testing without login):**
```
GET /api/slack/status?userId=123
```

### Disconnect
```
DELETE /api/slack/disconnect
```
Removes the authenticated user's Slack webhook URL.

**Alternative (for testing without login):**
```
DELETE /api/slack/disconnect?userId=123
```

## Troubleshooting

### "Invalid redirect_uri"
- Make sure the redirect URI in your `.env` matches exactly what you added in Slack app settings
- Check for trailing slashes, http vs https, etc.

### "No webhook URL received"
- Make sure "Incoming Webhooks" is activated in your Slack app
- The `incoming-webhook` scope is automatically available when "Incoming Webhooks" is enabled
- The scope is automatically requested in the OAuth URL by the code

### Notifications not sending
- Check that the user has installed the app (use `/api/slack/status` when logged in)
- Verify the webhook URL is stored in the database:
  ```sql
  SELECT id, email, slack_webhook_url FROM users WHERE email = 'user@example.com';
  ```
- Check server logs for error messages
- Make sure the `userId` in the trend creation matches the user who installed Slack

### Multiple clients
- Each client needs to install the app separately
- Each installation creates a unique webhook URL
- Notifications are sent to each client's configured channel

## Distribution Options

### Option 1: Private Distribution (Recommended for B2B)
- Keep your app private (don't submit to Slack App Directory)
- Share install link directly with clients:
  ```
  https://app.showstop.ai/api/slack/install
  ```
  - Clients should be logged in when clicking this link
  - Or provide the link in your app's settings page where users are already authenticated

### Option 2: Public Distribution
- Submit your app to Slack App Directory
- Clients can find and install it themselves
- Requires app review by Slack

## Security Notes

- The `state` parameter in OAuth flow includes the `userId` to prevent CSRF attacks
- Webhook URLs are stored securely in the database
- Users can disconnect their Slack integration at any time
