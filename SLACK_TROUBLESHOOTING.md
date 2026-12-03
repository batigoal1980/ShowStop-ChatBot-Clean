# Slack OAuth Troubleshooting Guide

## Common Errors and Solutions

### Error: "Invalid permissions requested - invalid_scope"

**Cause**: The scope name is incorrect or the app isn't configured properly.

**Solution**:
1. Go to https://api.slack.com/apps → Your App
2. Go to **"Incoming Webhooks"** (left sidebar)
3. Make sure **"Activate Incoming Webhooks"** is toggled **ON**
4. The scope `incoming-webhook` (singular, with hyphen) should be automatically available
5. Try the installation again

### Error: "No scopes requested"

**Cause**: The OAuth URL doesn't include a scope parameter.

**Solution**:
- The code automatically includes `scope=incoming-webhook` in the OAuth URL
- Make sure "Incoming Webhooks" is enabled in your app settings
- Verify your `.env` has `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` set correctly

### Error: "Invalid redirect_uri"

**Cause**: The redirect URI in your `.env` doesn't match what's configured in Slack.

**Solution**:
1. Check your `.env` file:
   ```bash
   SLACK_REDIRECT_URI=http://localhost:5001/api/slack/callback
   ```
2. Go to https://api.slack.com/apps → Your App → **"OAuth & Permissions"**
3. Under **"Redirect URLs"**, make sure you have:
   - `http://localhost:5001/api/slack/callback` (for development)
   - `https://app.showstop.ai/api/slack/callback` (for production)
4. Click **"Save URLs"**
5. The redirect URI must match **exactly** (including http vs https, port numbers, etc.)

### Error: "No webhook URL received"

**Cause**: The OAuth response doesn't include the webhook URL.

**Solution**:
1. Make sure "Incoming Webhooks" is enabled in your Slack app
2. During OAuth, make sure you select a channel when prompted
3. Check server logs for the OAuth response
4. Verify the OAuth response includes `incoming_webhook.url` field

## Verification Steps

### 1. Check Slack App Configuration

1. Go to https://api.slack.com/apps
2. Select your app
3. Verify:
   - ✅ **"Incoming Webhooks"** is toggled ON
   - ✅ **"OAuth & Permissions"** has your redirect URLs configured
   - ✅ **Client ID** and **Client Secret** are visible

### 2. Check Environment Variables

```bash
# In your .env file, verify:
SLACK_CLIENT_ID=your_client_id_here
SLACK_CLIENT_SECRET=your_client_secret_here
SLACK_REDIRECT_URI=http://localhost:5001/api/slack/callback
```

### 3. Test OAuth URL

Visit this URL (replace `YOUR_USER_ID` with an actual user ID):
```
http://localhost:5001/api/slack/install?userId=YOUR_USER_ID
```

You should be redirected to Slack. If you see an error, check:
- Server console logs for the OAuth URL being generated
- Browser console for any errors
- Slack's error message (it will show what's wrong)

### 4. Check Database

After successful installation, verify the webhook URL was stored:

```sql
SELECT id, email, slack_webhook_url FROM users WHERE id = YOUR_USER_ID;
```

The `slack_webhook_url` should contain a URL starting with `https://hooks.slack.com/services/...`

## Still Having Issues?

1. **Check server logs** - Look for error messages when visiting `/api/slack/install`
2. **Check Slack app settings** - Make sure everything matches the setup guide
3. **Try a fresh installation** - Sometimes Slack caches old configurations
4. **Verify redirect URI** - Must match exactly between `.env` and Slack app settings

## Quick Checklist

- [ ] "Incoming Webhooks" is enabled in Slack app
- [ ] Redirect URLs are configured in Slack app
- [ ] `.env` has `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, and `SLACK_REDIRECT_URI`
- [ ] Redirect URI in `.env` matches exactly what's in Slack app settings
- [ ] Server is running and accessible
- [ ] Database migration has been run (adds `slack_webhook_url` column)
