# Railway Custom Domain SSL Setup Guide

## Problem
Your custom domain `app.showstop.ai` is showing "Not Secure" even though the CNAME record is correctly pointing to `y82avdbf.up.railway.app`.

## Solution
Railway automatically provisions SSL certificates for custom domains, but you need to add the domain in Railway's dashboard first.

## Step-by-Step Fix

### Step 1: Add Custom Domain in Railway Dashboard

1. Go to your Railway project dashboard: https://railway.app
2. Select your service (the one with URL `y82avdbf.up.railway.app`)
3. Go to **Settings** → **Networking** (or **Domains** tab)
4. Click **Add Custom Domain** or **Add Domain**
5. Enter your domain: `app.showstop.ai`
6. Click **Add** or **Save**

### Step 2: Verify DNS Record

Railway will verify that your CNAME record is correctly configured:

- **Type**: CNAME
- **Name**: `app` (or `app.showstop.ai` depending on your DNS provider)
- **Value**: `y82avdbf.up.railway.app`

**Note**: Some DNS providers require the full domain:
- **Name**: `app.showstop.ai`
- **Value**: `y82avdbf.up.railway.app`

### Step 3: Wait for SSL Certificate Provisioning

After Railway verifies your DNS:
1. Railway will automatically provision an SSL certificate via Let's Encrypt
2. This usually takes **2-5 minutes**, but can take up to 24 hours
3. You'll see a status indicator in Railway dashboard:
   - ⏳ **Pending** - DNS verification in progress
   - 🔄 **Provisioning** - SSL certificate being issued
   - ✅ **Active** - Domain is live with SSL

### Step 4: Verify SSL Certificate

Once the status shows **Active**:

1. Visit `https://app.showstop.ai` in your browser
2. Check the address bar - it should show a **lock icon** 🔒 instead of "Not Secure"
3. Click the lock icon to verify certificate details:
   - **Issued by**: Let's Encrypt
   - **Valid for**: `app.showstop.ai`

## Troubleshooting

### Issue: Domain Status Stuck on "Pending"

**Possible causes:**
- DNS propagation hasn't completed (can take up to 48 hours)
- CNAME record is incorrect
- DNS provider hasn't updated

**Solutions:**
1. Verify CNAME record using online tools:
   ```bash
   # Check DNS record
   dig app.showstop.ai CNAME
   # or
   nslookup app.showstop.ai
   ```
2. Ensure CNAME points exactly to: `y82avdbf.up.railway.app`
3. Wait 24-48 hours for DNS propagation

### Issue: SSL Certificate Not Provisioning

**Possible causes:**
- Domain verification failed
- Let's Encrypt rate limiting
- Railway service issue

**Solutions:**
1. Remove and re-add the domain in Railway
2. Wait 24 hours (Let's Encrypt has rate limits)
3. Check Railway status page: https://status.railway.app
4. Contact Railway support if issue persists

### Issue: "Not Secure" Still Showing After SSL is Active ✅

**This is the most common issue!** Your SSL certificate is valid, but Chrome is showing cached security status.

**Quick Fix Steps (in order):**

1. **Hard Refresh the Page** (Most Important!)
   - **Mac**: `Cmd + Shift + R` or `Cmd + Option + R`
   - **Windows/Linux**: `Ctrl + Shift + R` or `Ctrl + F5`
   - This forces Chrome to reload the page and re-check the SSL certificate

2. **Clear Site Data**
   - Click the lock icon (or "Not Secure") in the address bar
   - Click "Cookies and site data"
   - Click "Clear data" or "Remove"
   - Reload the page

3. **Try Incognito/Private Mode**
   - Open a new incognito window (Cmd+Shift+N on Mac, Ctrl+Shift+N on Windows)
   - Visit `https://app.showstop.ai`
   - If it shows secure in incognito, it's definitely a cache issue

4. **Clear Chrome's SSL State** (Advanced)
   - Go to `chrome://settings/clearBrowserData`
   - Select "Advanced" tab
   - Check "Cached images and files" and "Hosted app data"
   - Time range: "All time"
   - Click "Clear data"
   - **OR** go to `chrome://net-internals/#hsts` and delete `app.showstop.ai` from the HSTS list

5. **Verify Certificate is Actually Valid**
   ```bash
   # Run this command - you should see "Verify return code: 0 (ok)"
   openssl s_client -connect app.showstop.ai:443 -servername app.showstop.ai < /dev/null 2>&1 | grep "Verify return code"
   ```

**If still not working after all steps:**
- Wait 5-10 minutes (certificate propagation can take time)
- Check Railway dashboard - domain should show "Active" status
- Try a different browser (Firefox, Safari) to confirm it's Chrome-specific
- Check for mixed content warnings in Chrome DevTools Console (F12)

### Issue: Certificate Expired or Invalid

Railway automatically renews Let's Encrypt certificates, but if you see expiration:

1. Go to Railway dashboard → Settings → Networking
2. Click on your domain
3. Click **Renew Certificate** or **Re-provision SSL**
4. Wait 2-5 minutes for renewal

## DNS Provider-Specific Notes

### Cloudflare
- Make sure **SSL/TLS encryption mode** is set to **Full** or **Full (strict)**
- Don't use Cloudflare's proxy (orange cloud) - it can interfere with Railway's SSL
- Set DNS record to **DNS only** (gray cloud)

### GoDaddy / Namecheap / Other
- Ensure CNAME record is exactly: `y82avdbf.up.railway.app`
- Some providers require trailing dot: `y82avdbf.up.railway.app.`
- Wait for DNS propagation (can take up to 48 hours)

## Verification Commands

After setup, verify everything is working:

```bash
# Check DNS resolution
dig app.showstop.ai +short

# Check SSL certificate
openssl s_client -connect app.showstop.ai:443 -servername app.showstop.ai

# Test HTTPS connection
curl -I https://app.showstop.ai
```

## Expected Result

✅ **Success indicators:**
- Railway dashboard shows domain status as **Active**
- Browser shows 🔒 lock icon (not "Not Secure")
- URL bar shows `https://app.showstop.ai` (green/secure)
- Certificate is valid and issued by Let's Encrypt

## Important Notes

1. **Railway automatically renews certificates** - no manual action needed
2. **DNS changes can take 24-48 hours** to fully propagate globally
3. **SSL provisioning is automatic** - Railway handles Let's Encrypt for you
4. **Don't manually configure SSL** - Railway manages this automatically

## Next Steps

After SSL is active:
1. Update any hardcoded HTTP URLs in your app to HTTPS
2. Update environment variables if needed:
   ```bash
   FRONTEND_URL=https://app.showstop.ai
   CORS_ORIGIN=https://app.showstop.ai
   ```
3. Test all functionality to ensure HTTPS works correctly
4. Update Stripe webhook URL if needed (should already be using HTTPS)

