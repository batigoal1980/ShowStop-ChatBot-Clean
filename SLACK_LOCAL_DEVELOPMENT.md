# Slack OAuth Local Development Setup

Slack requires HTTPS for OAuth redirect URIs, but your local server runs on HTTP. Here are solutions:

## Solution 1: Use ngrok (Recommended for Local Development)

ngrok creates a secure HTTPS tunnel to your local server.

### Step 1: Install ngrok

```bash
# macOS
brew install ngrok

# Or download from https://ngrok.com/download
```

### Step 2: Start Your Local Server

```bash
npm run dev
# Server should be running on http://localhost:5001
```

### Step 3: Start ngrok

In a new terminal:

```bash
ngrok http 5001
```

You'll see output like:
```
Forwarding  https://abc123.ngrok.io -> http://localhost:5001
```

### Step 4: Update Your .env

```bash
SLACK_REDIRECT_URI=https://abc123.ngrok.io/api/slack/callback
```

**Important**: Replace `abc123.ngrok.io` with your actual ngrok URL.

### Step 5: Update Slack App Settings

1. Go to https://api.slack.com/apps → Your App
2. Go to **"OAuth & Permissions"**
3. Under **"Redirect URLs"**, add:
   - `https://abc123.ngrok.io/api/slack/callback` (your ngrok URL)
4. Click **"Save URLs"**

### Step 6: Restart Your Server

Restart your server to pick up the new `.env` value.

### Note About ngrok URLs

- **Free ngrok**: URLs change every time you restart ngrok
- **Paid ngrok**: You can get a static domain
- Each time ngrok restarts, you'll need to update both `.env` and Slack app settings

## Solution 2: Use Production URL for Testing

If you have a production server already set up:

1. Update `.env`:
   ```bash
   SLACK_REDIRECT_URI=https://app.showstop.ai/api/slack/callback
   ```

2. Make sure this URL is added to your Slack app's redirect URLs
3. Deploy your code to production
4. Test the OAuth flow on production

## Solution 3: Local SSL Certificate (Advanced)

You can set up local HTTPS with a self-signed certificate, but this requires:
- Generating SSL certificates
- Configuring your server to use HTTPS
- Adding the certificate to your browser's trusted certificates

This is more complex and not recommended unless you specifically need it.

## Recommended Approach

For local development, **use ngrok**:
- ✅ Quick to set up
- ✅ Works immediately
- ✅ Secure HTTPS (required by Slack)
- ⚠️ URL changes on restart (free tier)

For production testing, **use your production URL**:
- ✅ Stable URL
- ✅ No additional tools needed
- ✅ Real-world testing environment
