# Railway Cron Job Setup Guide

## 🚂 **Simple Railway Cron Deployment**

Since your main app is already on Railway, here's the easiest way to add the daily cron job:

### **Option 1: Add to Existing Service (Recommended)**

1. **Update your main Railway service** to include the cron scheduler:
   
   ```bash
   # Add node-cron dependency to your main package.json
   npm install node-cron
   ```

2. **Add cron start script** to your main `package.json`:
   
   ```json
   "scripts": {
     "start:prod": "node server/index.js",
     "start:cron": "node scripts/cron-scheduler.js"
   }
   ```

3. **In Railway Dashboard**:
   - Go to your existing ShowStop project
   - Settings → Environment → Add Variable:
     - `ENABLE_CRON_JOBS` = `true`
   - Settings → Deploy → Edit Start Command:
     - Change from: `npm run start:prod`
     - Change to: `npm run start:prod & npm run start:cron`

### **Option 2: Separate Cron Service (Advanced)**

1. **Link to your existing project**:
   ```bash
   railway link
   # Select your ShowStop project
   ```

2. **Create new service**:
   ```bash
   railway service create copy-clustering-cron
   ```

3. **Deploy cron service**:
   ```bash
   railway up --service copy-clustering-cron
   ```

### **Option 3: Manual Trigger (For Testing)**

You can also trigger it manually anytime:

```bash
# Test locally first
node scripts/batch-copy-theme-clustering.js --dry-run --max-accounts=3

# Run full batch locally  
node scripts/batch-copy-theme-clustering.js --skip-cache --parallel=4

# Or via Railway service (if deployed)
curl -X POST https://your-railway-domain.railway.app/trigger
```

## ⏰ **Schedule Details:**

- **Time**: 4:15 PM PST daily (00:15 UTC)
- **Command**: `node scripts/batch-copy-theme-clustering.js --skip-cache --parallel=4`
- **Accounts**: All 10 active accounts (auto-discovered)
- **Duration**: ~15-20 minutes
- **Cache Strategy**: Only processes accounts without today's cache

## 🎯 **Recommended Next Step:**

**Option 1** is simplest - just add the cron scheduler to your existing Railway service. Would you like me to help set that up?

